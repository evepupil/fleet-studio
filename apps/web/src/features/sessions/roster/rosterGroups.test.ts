import type { SessionView } from "@fleet/core";
import { describe, expect, it } from "vitest";
import { groupRoster, listGroups, membersOf } from "./rosterGroups";

let seq = 0;
function session(
  opts: {
    id?: string;
    projectKey?: string;
    projectName?: string;
    groupName?: string;
    workflow?: string;
    removedAt?: string | null;
  } = {},
): SessionView {
  seq += 1;
  const projectKey = opts.projectKey ?? "p1";
  return {
    id: opts.id ?? `s${seq}`,
    name: `n${seq}`,
    role: "",
    description: "",
    groupName: opts.groupName ?? "",
    workflow: opts.workflow ?? "",
    projectKey,
    projectName: opts.projectName ?? projectKey,
    projectPath: `/code/${projectKey}`,
    agent: "claude-code",
    agentLabel: "Claude Code",
    agentRef: null,
    cwd: `/code/${projectKey}`,
    model: null,
    origin: "created",
    createdAt: "2026-12-01T00:00:00.000Z",
    removedAt: opts.removedAt ?? null,
    state: "idle",
    queuedCount: 0,
    lastTurn: null,
  };
}

describe("groupRoster", () => {
  it("项目按名字排", () => {
    const result = groupRoster([
      session({ projectKey: "k2", projectName: "beta" }),
      session({ projectKey: "k1", projectName: "alpha" }),
    ]);
    expect(result.map((p) => p.projectName)).toEqual(["alpha", "beta"]);
  });

  it("组按名字排，没有组的排最后", () => {
    const result = groupRoster([
      session({ groupName: "" }),
      session({ groupName: "b组" }),
      session({ groupName: "a组" }),
    ]);
    expect(result[0]?.groups.map((g) => g.name)).toEqual(["a组", "b组", ""]);
  });

  it("组内保持输入顺序", () => {
    const result = groupRoster([
      session({ id: "z", groupName: "g" }),
      session({ id: "a", groupName: "g" }),
      session({ id: "m", groupName: "g" }),
    ]);
    expect(result[0]?.groups[0]?.sessions.map((s) => s.id)).toEqual(["z", "a", "m"]);
  });

  it("跳过已移出名册的，计数只算在册的", () => {
    const result = groupRoster([
      session({ groupName: "g" }),
      session({ groupName: "g", removedAt: "2026-12-01T01:00:00.000Z" }),
      session({ groupName: "" }),
    ]);
    expect(result[0]?.count).toBe(2);
    expect(result[0]?.groups.flatMap((g) => g.sessions)).toHaveLength(2);
  });

  it("全部移出的项目不出现", () => {
    expect(groupRoster([session({ removedAt: "2026-12-01T01:00:00.000Z" })])).toEqual([]);
  });

  it("每个项目各自计数，并带上组的工作流", () => {
    const result = groupRoster([
      session({ projectKey: "k1", groupName: "g", workflow: "标准" }),
      session({ projectKey: "k1", groupName: "h" }),
      session({ projectKey: "k2" }),
    ]);
    expect(result.map((p) => p.count)).toEqual([2, 1]);
    expect(result[0]?.groups[0]?.workflow).toBe("标准");
  });
});

describe("listGroups", () => {
  it("只列有名字的组，按项目再按组排", () => {
    const result = listGroups([
      session({ projectKey: "k2", projectName: "beta", groupName: "x" }),
      session({ projectKey: "k1", projectName: "alpha", groupName: "b" }),
      session({ projectKey: "k1", projectName: "alpha", groupName: "a" }),
      session({ projectKey: "k1", projectName: "alpha", groupName: "" }),
    ]);
    expect(result).toEqual([
      { projectKey: "k1", projectName: "alpha", projectPath: "/code/k1", groupName: "a" },
      { projectKey: "k1", projectName: "alpha", projectPath: "/code/k1", groupName: "b" },
      { projectKey: "k2", projectName: "beta", projectPath: "/code/k2", groupName: "x" },
    ]);
  });

  it("组里的会话都移出了就不列", () => {
    expect(
      listGroups([session({ groupName: "g", removedAt: "2026-12-01T01:00:00.000Z" })]),
    ).toEqual([]);
  });
});

describe("membersOf", () => {
  it("项目和组名都要对上，并跳过已移出的", () => {
    const hit = session({ id: "hit", projectKey: "k1", groupName: "g" });
    const list = [
      hit,
      session({ id: "otherGroup", projectKey: "k1", groupName: "h" }),
      session({ id: "otherProject", projectKey: "k2", groupName: "g" }),
      session({
        id: "removed",
        projectKey: "k1",
        groupName: "g",
        removedAt: "2026-12-01T01:00:00.000Z",
      }),
    ];
    expect(membersOf(list, "k1", "g").map((s) => s.id)).toEqual(["hit"]);
  });
});
