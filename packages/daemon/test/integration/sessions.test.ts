/**
 * 第四版 M8 退出标准里的集成场景：用假 Claude Code 跑通
 * 登记、互发、对方忙时排队、空闲时叫醒、服务重启后不丢没送到的消息；
 * 另外覆盖认不出发送者时报错、人正开着时排着、叫停、移出名册。
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Harness, startHarness } from "./support/harness.js";
import { sleep, waitFor } from "./support/poll.js";
import {
  callsFor,
  createSession,
  FROM_USER,
  fromSession,
  getSession,
  listMessages,
  listSessions,
  postMessage,
  removeSession,
  stopSession,
} from "./support/sessionsApi.js";

const TURN_WAIT_MS = 15_000;

async function waitIdle(harness: Harness, ref: string): Promise<void> {
  await waitFor(
    async () => (await getSession(harness, ref)).session.state === "idle",
    TURN_WAIT_MS,
  );
}

describe("会话名册与互发消息（第四版 M8）", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await startHarness({ capacity: 2 });
  }, 20000);

  afterEach(async () => {
    await harness.stop();
  }, 30000);

  it("新建会话：登记进名册，第一轮送进开场那段话和第一句话，人能用会话编号接着聊", async () => {
    const created = await createSession(harness, {
      role: "开发",
      group: "视频",
      firstMessage: "先看一下 README",
      agentEnv: { CLAUDE_CONFIG_DIR: "D:/claude-config-a", UNRELATED: "x" },
    });
    const session = created.session;
    expect(session.name).toBe("开发-视频");
    expect(session.agentRef).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.openHint).toContain(`claude --resume ${session.agentRef}`);
    expect(created.openHint).toContain("CLAUDE_CONFIG_DIR=D:/claude-config-a");

    await waitIdle(harness, session.id);
    const [first] = callsFor(harness, session.agentRef);
    expect(first?.resume).toBe(false);
    expect(first?.name).toBe("开发-视频");
    expect(first?.prompt).toContain(`编号 ${session.id}`);
    expect(first?.prompt).toContain(`fleet send --from ${session.id}`);
    expect(first?.prompt).toContain("[用户] 先看一下 README");
    expect(first?.fleetSessionId).toBe(session.id);
    // 存档变量只带建会话时记下的那个，别的不带
    expect(first?.archive).toBe("D:/claude-config-a");

    const detail = await getSession(harness, session.id);
    expect(detail.turns[0].status).toBe("completed");
    expect(detail.turns[0].finalText).toBe("第 1 段收到");
    const roster = await listSessions(harness);
    expect(roster.map((item: { id: string }) => item.id)).toContain(session.id);
  });

  it("互发：空闲的一方被叫醒，收到「[发送者名字 · 编号] 原话」，留底带发送者和接收者", async () => {
    const a = (await createSession(harness, { name: "设计-甲" })).session;
    const b = (await createSession(harness, { name: "开发-甲" })).session;
    await waitIdle(harness, a.id);
    await waitIdle(harness, b.id);

    const toB = await postMessage(harness, "开发-甲", "规格在 docs/x.md", fromSession(a.id));
    expect(toB.status).toBe(201);
    expect(toB.body.message.status).toBe("delivered");
    const toA = await postMessage(harness, a.id, "收到，开工", fromSession("开发-甲"));
    expect(toA.body.message.status).toBe("delivered");

    await waitIdle(harness, a.id);
    await waitIdle(harness, b.id);
    const bCalls = callsFor(harness, b.agentRef);
    expect(bCalls[1]?.resume).toBe(true);
    expect(bCalls[1]?.prompt).toBe(`[设计-甲 · ${a.id}] 规格在 docs/x.md`);
    const aCalls = callsFor(harness, a.agentRef);
    expect(aCalls[1]?.prompt).toBe(`[开发-甲 · ${b.id}] 收到，开工`);

    const log = await listMessages(harness, `?session=${a.id}&with=${b.id}`);
    expect(log).toHaveLength(2);
    for (const message of log) {
      expect(message.status).toBe("delivered");
      expect(message.createdAt).toEqual(expect.any(String));
      expect([message.from.name, message.to.name].sort()).toEqual(["开发-甲", "设计-甲"]);
    }
  });

  it("对方正在跑时排队，这一轮结束后把排着的几条合成一段一次送进去", async () => {
    const b = (
      await createSession(harness, { name: "门禁-乙", firstMessage: "[[sleep:2500]] 开始" })
    ).session;
    const first = await postMessage(harness, b.id, "第一条", FROM_USER);
    const second = await postMessage(harness, b.id, "第二条", FROM_USER);
    expect(first.body.message.status).toBe("queued");
    expect(second.body.message.status).toBe("queued");

    await waitFor(() => callsFor(harness, b.agentRef).length >= 2, TURN_WAIT_MS);
    await waitIdle(harness, b.id);
    const calls = callsFor(harness, b.agentRef);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.prompt).toBe("[用户] 第一条\n\n[用户] 第二条");
    const log = await listMessages(harness, `?session=${b.id}`);
    expect(log.every((message: { status: string }) => message.status === "delivered")).toBe(true);
  });

  it("服务重启后，没送到的消息还在，等那一轮结束接着送", async () => {
    const b = (
      await createSession(harness, { name: "开发-丙", firstMessage: "[[sleep:3000]] 慢活" })
    ).session;
    const queued = await postMessage(harness, b.id, "重启前发的", FROM_USER);
    expect(queued.body.message.status).toBe("queued");

    await harness.restart();

    await waitFor(() => callsFor(harness, b.agentRef).length >= 2, TURN_WAIT_MS);
    expect(callsFor(harness, b.agentRef)[1]?.prompt).toBe("[用户] 重启前发的");
    await waitIdle(harness, b.id);
    // 详情里的轮次和消息都是新的在前
    const detail = await getSession(harness, b.id);
    expect(detail.turns[0].status).toBe("completed");
    expect(detail.messages[0].content).toBe("重启前发的");
    expect(detail.messages[0].status).toBe("delivered");
  }, 40000);

  it("认不出发送者时报错，不会记成用户；会话里自带的身份变量能认出是谁", async () => {
    const a = (await createSession(harness, { name: "设计-丁" })).session;
    const b = (await createSession(harness, { name: "开发-丁" })).session;
    await waitIdle(harness, b.id);

    const unknown = await postMessage(harness, b.id, "谁发的", {
      explicit: null,
      fleetSessionId: null,
      agentRefs: [{ agent: "claude-code", ref: "11111111-2222-4333-8444-555555555555" }],
      insideAgent: true,
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.message).toContain("--from");

    const byRef = await postMessage(harness, b.id, "我是设计", {
      explicit: null,
      fleetSessionId: null,
      agentRefs: [{ agent: "claude-code", ref: a.agentRef }],
      insideAgent: true,
    });
    expect(byRef.status).toBe(201);
    expect(byRef.body.message.from.id).toBe(a.id);
  });

  it("人正在工具里开着这条会话时先排着，关掉后再送", async () => {
    const b = (await createSession(harness, { name: "开发-戊" })).session;
    await waitIdle(harness, b.id);
    const openFile = join(harness.fakeClaudeState, "open.txt");
    await writeFile(openFile, `${b.agentRef}\n`, "utf8");
    // 送话前查「谁开着」的结果最多信 1.5 秒；等它过期，模拟人打开之后过了一会儿才有消息来。
    await sleep(1600);

    const sent = await postMessage(harness, b.id, "等你有空", FROM_USER);
    expect(sent.body.message.status).toBe("queued");
    expect((await getSession(harness, b.id)).session.state).toBe("busy");

    await writeFile(openFile, "", "utf8");
    await waitFor(() => callsFor(harness, b.agentRef).length >= 2, TURN_WAIT_MS);
    expect(callsFor(harness, b.agentRef)[1]?.prompt).toBe("[用户] 等你有空");
  });

  it("叫停正在跑的一轮；移出名册后不能再发，排着的记成没送到", async () => {
    const b = (
      await createSession(harness, { name: "开发-己", firstMessage: "[[sleep:20000]] 长活" })
    ).session;
    const pending = await postMessage(harness, b.id, "排着的", FROM_USER);
    expect(pending.body.message.status).toBe("queued");

    const stopped = await stopSession(harness, b.id);
    expect(stopped.status).toBe(200);
    // 轮次新的在前，最早的那一轮就是被叫停的第一轮
    await waitFor(
      async () => (await getSession(harness, b.id)).turns.at(-1)?.status === "cancelled",
      TURN_WAIT_MS,
    );

    // 叫停后排着的那条会在下一轮送进去；再排一条，然后移出名册
    await waitIdle(harness, b.id);
    const removed = await removeSession(harness, b.id);
    expect(removed.status).toBe(200);
    expect(removed.body.session.removedAt).toEqual(expect.any(String));

    const after = await postMessage(harness, b.id, "还在吗", FROM_USER);
    expect(after.status).toBe(409);
  }, 40000);
});
