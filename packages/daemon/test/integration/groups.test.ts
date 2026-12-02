/**
 * 第四版 M9：一句话建组、装角色、单独往组里加人。用仓库自带的角色（设计、开发、门禁）和
 * 标准流程，Claude Code 指向假 Claude Code。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Harness, startHarness } from "./support/harness.js";
import { waitFor } from "./support/poll.js";
import { callsFor, createGroup, createSession, getSession } from "./support/sessionsApi.js";

const TURN_WAIT_MS = 15_000;

describe("一句话建组与装角色（第四版 M9）", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await startHarness({ capacity: 2 });
  }, 20000);

  afterEach(async () => {
    await harness.stop();
  }, 30000);

  it("按标准流程建齐设计、开发、门禁三条会话，每条的开场带职责、工作流和同组的另外两条", async () => {
    // 仓库自带的设计默认在反重力桌面端；测试里一律指向假 Claude Code。
    const { status, body } = await createGroup(harness, "视频", {
      agents: { 设计: "claude-code" },
      models: { 设计: "haiku" },
    });
    expect(status).toBe(201);
    expect(body.failed).toEqual([]);
    const sessions = body.sessions.map((item: { session: { name: string } }) => item.session);
    expect(sessions.map((session: { name: string }) => session.name)).toEqual([
      "设计-视频",
      "开发-视频",
      "门禁-视频",
    ]);
    for (const session of sessions) {
      expect(session.workflow).toBe("标准");
      expect(session.groupName).toBe("视频");
    }

    const [design, dev] = sessions;
    await waitFor(() => callsFor(harness, dev.agentRef).length >= 1, TURN_WAIT_MS);
    const devPrompt = callsFor(harness, dev.agentRef)[0]?.prompt ?? "";
    expect(devPrompt).toContain("角色「开发」");
    expect(devPrompt).toContain("你的职责：\n你负责实现");
    expect(devPrompt).toContain("这个组的工作流：\n设计：跟用户谈需求");
    expect(devPrompt).toContain(`- 设计-视频（${design.id}）：设计，Claude Code`);
    expect(devPrompt).toContain("- 门禁-视频（");
    expect(devPrompt).not.toContain(`- 开发-视频（`);

    await waitFor(() => callsFor(harness, design.agentRef).length >= 1, TURN_WAIT_MS);
    expect(callsFor(harness, design.agentRef)[0]?.model).toBe("haiku");
  });

  it("组已经有会话时再建组报冲突；单独加人沿用组的工作流，开场里有原来那几条", async () => {
    const onFake = { agents: { 设计: "claude-code" } };
    expect((await createGroup(harness, "音频", onFake)).status).toBe(201);
    const again = await createGroup(harness, "音频", onFake);
    expect(again.status).toBe(409);
    expect(again.body.error.message).toContain("fleet session new --group 音频");

    const extra = await createSession(harness, {
      name: "门禁二-音频",
      role: "门禁",
      group: "音频",
    });
    expect(extra.session.workflow).toBe("标准");
    await waitFor(() => callsFor(harness, extra.session.agentRef).length >= 1, TURN_WAIT_MS);
    const prompt = callsFor(harness, extra.session.agentRef)[0]?.prompt ?? "";
    expect(prompt).toContain("你负责把关");
    expect(prompt).toContain("这个组的工作流：");
    expect(prompt).toContain("- 门禁-音频（");
    await waitFor(
      async () => (await getSession(harness, extra.session.id)).session.state === "idle",
      TURN_WAIT_MS,
    );
  });

  it("用到的工具有一个不能用就整组不建（这里反重力桌面端没开、或临时目录不在它的项目里）", async () => {
    const result = await createGroup(harness, "丙", { agents: { 门禁: "antigravity-desktop" } });
    expect(result.status).not.toBe(201);
    const roster = await harness.fetch("/api/sessions");
    expect(await roster.json()).toEqual([]);
  });

  it("工作流不存在、或给了工作流里没有的角色，直接报错，名册里不留东西", async () => {
    expect((await createGroup(harness, "甲", { workflow: "没有这份" })).status).toBe(404);
    const badRole = await createGroup(harness, "乙", { agents: { 运维: "claude-code" } });
    expect(badRole.status).toBe(400);
    const roster = await harness.fetch("/api/sessions");
    expect(await roster.json()).toEqual([]);
  });
});
