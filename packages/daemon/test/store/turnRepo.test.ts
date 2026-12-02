import { describe, expect, it } from "vitest";
import { createRepos } from "../../src/store/createRepos.js";
import { createProjectRecord } from "./factories.js";
import { createSessionRecord, createTurnRecord } from "./sessionFactories.js";

function setup() {
  const repos = createRepos(":memory:");
  repos.projects.insert(createProjectRecord({ key: "p1" }));
  repos.sessions.insert(createSessionRecord({ id: "s1", name: "a" }));
  repos.sessions.insert(createSessionRecord({ id: "s2", name: "b" }));
  return repos;
}

describe("turnRepo", () => {
  it("insert 后 get 一致，含用量和 baselineSteps", () => {
    const { turns } = setup();
    expect(turns.get("none")).toBeNull();
    const turn = createTurnRecord({
      id: "s1.1",
      sessionId: "s1",
      pid: 42,
      processImage: "claude.exe",
      spawnedAt: "2026-01-01T00:00:01.000Z",
      exitCode: 0,
      killedBy: "stop",
      finalText: "好了",
      errorMessage: "x",
      baselineSteps: 7,
      usage: {
        inputTokens: 1,
        outputTokens: 2,
        cacheReadTokens: 3,
        cacheWriteTokens: 4,
        totalTokens: 10,
        costUsd: 0.5,
      },
    });
    turns.insert(turn);
    expect(turns.get("s1.1")).toEqual(turn);
    const plain = createTurnRecord({ id: "s1.2", sessionId: "s1", seq: 2 });
    turns.insert(plain);
    expect(turns.get("s1.2")).toEqual(plain);
  });

  it("update 带 usage 时六个用量字段一起写，其余字段不动", () => {
    const { turns } = setup();
    const turn = createTurnRecord({ id: "s1.1", sessionId: "s1", prompt: "p" });
    turns.insert(turn);
    turns.update("s1.1", {});
    expect(turns.get("s1.1")).toEqual(turn);
    const usage = {
      inputTokens: 11,
      outputTokens: 22,
      cacheReadTokens: 33,
      cacheWriteTokens: 44,
      totalTokens: 110,
      costUsd: 1.25,
    };
    turns.update("s1.1", {
      usage,
      status: "completed",
      endedAt: "2026-01-01T00:01:00.000Z",
      finalText: "ok",
      baselineSteps: 3,
    });
    expect(turns.get("s1.1")).toEqual({
      ...turn,
      usage,
      status: "completed",
      endedAt: "2026-01-01T00:01:00.000Z",
      finalText: "ok",
      baselineSteps: 3,
    });
  });

  it("listRunning 只返回运行中的，按开始时间升序", () => {
    const { turns } = setup();
    turns.insert(
      createTurnRecord({
        id: "s1.1",
        sessionId: "s1",
        seq: 1,
        status: "completed",
        startedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    turns.insert(
      createTurnRecord({
        id: "s1.2",
        sessionId: "s1",
        seq: 2,
        startedAt: "2026-01-01T00:00:09.000Z",
      }),
    );
    turns.insert(
      createTurnRecord({
        id: "s2.1",
        sessionId: "s2",
        seq: 1,
        startedAt: "2026-01-01T00:00:05.000Z",
      }),
    );
    expect(turns.listRunning().map((t) => t.id)).toEqual(["s2.1", "s1.2"]);
  });

  it("listBySession 新的在前，并遵守 limit，只看该会话", () => {
    const { turns } = setup();
    for (const seq of [1, 2, 3]) {
      turns.insert(createTurnRecord({ id: `s1.${seq}`, sessionId: "s1", seq }));
    }
    turns.insert(createTurnRecord({ id: "s2.1", sessionId: "s2", seq: 1 }));
    expect(turns.listBySession("s1", 10).map((t) => t.seq)).toEqual([3, 2, 1]);
    expect(turns.listBySession("s1", 2).map((t) => t.seq)).toEqual([3, 2]);
    expect(turns.listBySession("none", 5)).toEqual([]);
  });
});
