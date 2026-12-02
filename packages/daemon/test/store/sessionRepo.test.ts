import { describe, expect, it } from "vitest";
import { createRepos } from "../../src/store/createRepos.js";
import { createProjectRecord } from "./factories.js";
import { createSessionRecord } from "./sessionFactories.js";

function setup() {
  const repos = createRepos(":memory:");
  repos.projects.insert(createProjectRecord({ key: "p1" }));
  repos.projects.insert(createProjectRecord({ key: "p2", path: "C:\\code\\two", name: "two" }));
  return repos;
}

describe("sessionRepo", () => {
  it("insert 后 get 一致，含 JSON 列和各个 null 字段", () => {
    const { sessions } = setup();
    expect(sessions.get("nope")).toBeNull();
    const full = createSessionRecord({
      id: "s1",
      name: "a",
      agentRef: "ref-1",
      model: "opus",
      agentEnv: { CLAUDE_CONFIG_DIR: "C:\\x" },
      extraArgs: ["--strict-mcp-config", "--foo"],
      removedAt: "2026-02-01T00:00:00.000Z",
      latestTurnSeq: 3,
    });
    sessions.insert(full);
    expect(sessions.get("s1")).toEqual(full);
    const empty = createSessionRecord({ id: "s2", name: "b" });
    sessions.insert(empty);
    expect(sessions.get("s2")).toEqual(empty);
  });

  it("update 只改给出的字段", () => {
    const { sessions } = setup();
    const base = createSessionRecord({ id: "s1", name: "a", description: "d" });
    sessions.insert(base);
    sessions.update("s1", {});
    expect(sessions.get("s1")).toEqual(base);
    sessions.update("s1", { agentRef: "r", latestTurnSeq: 2 });
    expect(sessions.get("s1")).toEqual({ ...base, agentRef: "r", latestTurnSeq: 2 });
    sessions.update("s1", { name: "z", description: "新", removedAt: "2026-03-01T00:00:00.000Z" });
    expect(sessions.get("s1")).toEqual({
      ...base,
      agentRef: "r",
      latestTurnSeq: 2,
      name: "z",
      description: "新",
      removedAt: "2026-03-01T00:00:00.000Z",
    });
  });

  it("list 按项目、组、是否含移出筛选，并按项目、组、创建时间排序", () => {
    const { sessions } = setup();
    sessions.insert(createSessionRecord({ id: "a", name: "a", projectKey: "p2", groupName: "x" }));
    sessions.insert(
      createSessionRecord({
        id: "b",
        name: "b",
        projectKey: "p1",
        groupName: "y",
        createdAt: "2026-01-02T00:00:00.000Z",
      }),
    );
    sessions.insert(
      createSessionRecord({
        id: "c",
        name: "c",
        projectKey: "p1",
        groupName: "y",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    sessions.insert(createSessionRecord({ id: "d", name: "d", projectKey: "p1", groupName: "x" }));
    sessions.insert(
      createSessionRecord({
        id: "e",
        name: "e",
        projectKey: "p1",
        groupName: "x",
        removedAt: "2026-02-01T00:00:00.000Z",
      }),
    );
    const ids = (r: { id: string }[]): string[] => r.map((s) => s.id);
    expect(ids(sessions.list({ includeRemoved: false }))).toEqual(["d", "c", "b", "a"]);
    expect(ids(sessions.list({ includeRemoved: true }))).toEqual(["d", "e", "c", "b", "a"]);
    expect(ids(sessions.list({ includeRemoved: false, projectKey: "p1" }))).toEqual([
      "d",
      "c",
      "b",
    ]);
    expect(ids(sessions.list({ includeRemoved: false, groupName: "y" }))).toEqual(["c", "b"]);
    expect(ids(sessions.list({ includeRemoved: false, projectKey: "p2", groupName: "y" }))).toEqual(
      [],
    );
  });

  it("listAll 含移出的，按创建时间升序", () => {
    const { sessions } = setup();
    sessions.insert(
      createSessionRecord({ id: "a", name: "a", createdAt: "2026-01-02T00:00:00.000Z" }),
    );
    sessions.insert(
      createSessionRecord({
        id: "b",
        name: "b",
        createdAt: "2026-01-01T00:00:00.000Z",
        removedAt: "2026-02-01T00:00:00.000Z",
      }),
    );
    expect(sessions.listAll().map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("没移出的会话重名会被拒，移出后名字可以复用", () => {
    const { sessions } = setup();
    sessions.insert(createSessionRecord({ id: "a", name: "same" }));
    expect(() => sessions.insert(createSessionRecord({ id: "b", name: "same" }))).toThrow();
    sessions.update("a", { removedAt: "2026-02-01T00:00:00.000Z" });
    expect(() => sessions.insert(createSessionRecord({ id: "b", name: "same" }))).not.toThrow();
    expect(sessions.listAll()).toHaveLength(2);
  });
});
