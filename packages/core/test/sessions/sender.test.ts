import { describe, expect, it } from "vitest";
import { resolveSender, type SenderHint } from "../../src/sessions/sender.js";
import { session } from "./fixtures.js";

function hint(overrides: Partial<SenderHint> = {}): SenderHint {
  return { explicit: null, fleetSessionId: null, agentRefs: [], insideAgent: false, ...overrides };
}

const alice = session({ id: "s2222", name: "alice", agentRef: "ref-a" });
const bob = session({ id: "s3333", name: "bob", agentRef: "ref-b", agent: "antigravity-desktop" });
const gone = session({ id: "s4444", name: "gone", agentRef: "ref-g", removedAt: "2026-12-01" });
const all = [alice, bob, gone];

describe("resolveSender", () => {
  it("明确写「用户」是用户", () => {
    expect(resolveSender(hint({ explicit: "用户" }), all)).toEqual({ kind: "user" });
    expect(resolveSender(hint({ explicit: " 用户 " }), all)).toEqual({ kind: "user" });
  });

  it("明确写名字或编号能认出会话", () => {
    expect(resolveSender(hint({ explicit: "alice" }), all)).toEqual({
      kind: "session",
      session: alice,
    });
    expect(resolveSender(hint({ explicit: "S3333" }), all)).toEqual({
      kind: "session",
      session: bob,
    });
  });

  it("明确写了不认识的或已移出的是错误", () => {
    expect(resolveSender(hint({ explicit: "nobody" }), all).kind).toBe("error");
    expect(resolveSender(hint({ explicit: "s4444" }), all).kind).toBe("error");
  });

  it("环境里的会话编号对应在册会话就是它", () => {
    expect(resolveSender(hint({ fleetSessionId: "s2222" }), all)).toEqual({
      kind: "session",
      session: alice,
    });
  });

  it("环境里的会话编号对应已移出的会话是错误", () => {
    expect(resolveSender(hint({ fleetSessionId: "s4444" }), all).kind).toBe("error");
  });

  it("按 agent 和会话编号匹配在册会话", () => {
    const result = resolveSender(
      hint({ agentRefs: [{ agent: "antigravity-desktop", ref: "ref-b" }] }),
      all,
    );
    expect(result).toEqual({ kind: "session", session: bob });
  });

  it("agent 不同或会话已移出时不匹配", () => {
    const wrongAgent = resolveSender(
      hint({ agentRefs: [{ agent: "claude-code", ref: "ref-b" }] }),
      all,
    );
    expect(wrongAgent.kind).toBe("error");
    const removed = resolveSender(
      hint({ agentRefs: [{ agent: "claude-code", ref: "ref-g" }] }),
      all,
    );
    expect(removed.kind).toBe("error");
  });

  it("认不出又有会话迹象时报错，并提示 --from", () => {
    for (const h of [
      hint({ fleetSessionId: "sxxxx" }),
      hint({ agentRefs: [{ agent: "claude-code", ref: "unknown" }] }),
      hint({ insideAgent: true }),
    ]) {
      const result = resolveSender(h, all);
      expect(result.kind).toBe("error");
      if (result.kind === "error") {
        expect(result.message).toContain("--from");
      }
    }
  });

  it("在 agent 里认不出的发送者绝不当成用户", () => {
    const result = resolveSender(hint({ insideAgent: true }), []);
    expect(result).not.toEqual({ kind: "user" });
  });

  it("没有任何线索才当成用户", () => {
    expect(resolveSender(hint(), all)).toEqual({ kind: "user" });
  });
});
