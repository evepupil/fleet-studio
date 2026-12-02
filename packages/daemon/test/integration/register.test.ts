/**
 * 第四版 M11：手动开的会话登记进名册后能收能发。收消息两条路：
 * 会话自己在后台挂着收件箱时直接交给它；没挂、人又开着窗口时先排着，之后取得到。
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
  inbox,
  insideClaude,
  postMessage,
  registerSession,
} from "./support/sessionsApi.js";

const MANUAL_REF = "11111111-2222-4333-8444-555555555555";

describe("手动开的会话登记与收件箱（第四版 M11）", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await startHarness({ capacity: 2 });
  }, 20000);

  afterEach(async () => {
    await harness.stop();
  }, 30000);

  it("在会话里运行就认出是哪条，打印开场和挂收件箱的办法；同一条再登记报冲突", async () => {
    const first = await registerSession(harness, insideClaude(MANUAL_REF), {
      role: "设计",
      group: "手动",
    });
    expect(first.status).toBe(201);
    expect(first.body.session.origin).toBe("registered");
    expect(first.body.session.agent).toBe("claude-code");
    expect(first.body.session.agentRef).toBe(MANUAL_REF);
    expect(first.body.intro).toContain("你的职责：");
    expect(first.body.intro).toContain(`inbox --wait --from ${first.body.session.id}`);
    // 登记不开新的一轮，不去动那条会话
    expect(callsFor(harness, MANUAL_REF)).toEqual([]);

    const again = await registerSession(harness, insideClaude(MANUAL_REF));
    expect(again.status).toBe(409);
    const unknown = await registerSession(harness, { ...FROM_USER, insideAgent: true });
    expect(unknown.status).toBe(400);
  });

  it("登记后能发：靠工具自带的身份变量认出是它", async () => {
    const manual = (await registerSession(harness, insideClaude(MANUAL_REF), { name: "手动-甲" }))
      .body.session;
    const other = (await createSession(harness, { name: "开发-甲" })).session;
    const sent = await postMessage(harness, other.id, "我来了", insideClaude(MANUAL_REF));
    expect(sent.status).toBe(201);
    expect(sent.body.message.from.id).toBe(manual.id);
  });

  it("挂着收件箱时，别的会话发来的消息直接交给它，不去拉起工具", async () => {
    const manual = (await registerSession(harness, insideClaude(MANUAL_REF), { name: "手动-乙" }))
      .body.session;
    const other = (await createSession(harness, { name: "开发-乙" })).session;
    await waitFor(async () => callsFor(harness, other.agentRef).length >= 1, 15000);

    const waiting = inbox(harness, insideClaude(MANUAL_REF), 20);
    await sleep(300);
    const sent = await postMessage(harness, manual.id, "做完了，请验收", {
      explicit: other.id,
      fleetSessionId: null,
      agentRefs: [],
      insideAgent: true,
    });
    expect(sent.body.message.status).toBe("delivered");
    expect(sent.body.message.turnId).toBeNull();

    const got = await waiting;
    expect(got.status).toBe(200);
    expect(got.body.messages.map((item: { envelope: string }) => item.envelope)).toEqual([
      `[开发-乙 · ${other.id}] 做完了，请验收`,
    ]);
    expect(got.body.again).toContain(`inbox --wait --from ${manual.id}`);
    expect(callsFor(harness, MANUAL_REF)).toEqual([]);
  });

  it("没挂收件箱、人又开着窗口时先排着；之后取收件箱拿得到", async () => {
    const manual = (await registerSession(harness, insideClaude(MANUAL_REF), { name: "手动-丙" }))
      .body.session;
    await writeFile(join(harness.fakeClaudeState, "open.txt"), `${MANUAL_REF}\n`, "utf8");
    // 送话前查「谁开着」的结果最多信 1.5 秒（登记时顺手查过一次），等它过期。
    await sleep(1600);
    const sent = await postMessage(harness, manual.id, "排着的", FROM_USER);
    expect(sent.body.message.status).toBe("queued");

    const got = await inbox(harness, insideClaude(MANUAL_REF));
    expect(got.body.messages.map((item: { envelope: string }) => item.envelope)).toEqual([
      "[用户] 排着的",
    ]);
    const empty = await inbox(harness, insideClaude(MANUAL_REF));
    expect(empty.body.messages).toEqual([]);
    expect(callsFor(harness, MANUAL_REF)).toEqual([]);
  });

  it("同一条会话挂了两条收件箱：先挂的被顶替、安静返回，消息交给后挂的", async () => {
    const manual = (await registerSession(harness, insideClaude(MANUAL_REF), { name: "手动-丁" }))
      .body.session;
    const first = inbox(harness, insideClaude(MANUAL_REF), 20);
    await sleep(200);
    const second = inbox(harness, insideClaude(MANUAL_REF), 20);
    const replaced = await first;
    expect(replaced.body.superseded).toBe(true);
    expect(replaced.body.messages).toEqual([]);
    await postMessage(harness, manual.id, "给后挂的", FROM_USER);
    const got = await second;
    expect(got.body.superseded).toBe(false);
    expect(got.body.messages).toHaveLength(1);
  });

  it("用户没有收件箱", async () => {
    const got = await inbox(harness, FROM_USER);
    expect(got.status).toBe(400);
  });
});
