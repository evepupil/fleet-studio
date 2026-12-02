import { describe, expect, it } from "vitest";
import { resolveSessionRef } from "../../src/sessions/resolve.js";
import { session } from "./fixtures.js";

const alive = session({ id: "s2222", name: "alice" });
const removed = session({ id: "s3333", name: "bob", removedAt: "2026-12-01" });
const all = [alive, removed];

describe("resolveSessionRef", () => {
  it("编号匹配不分大小写", () => {
    expect(resolveSessionRef("S2222", all)).toBe(alive);
  });
  it("编号能找到已移出的会话", () => {
    expect(resolveSessionRef("s3333", all)).toBe(removed);
  });
  it("名字只在没移出的会话里匹配", () => {
    expect(resolveSessionRef("alice", all)).toBe(alive);
    expect(resolveSessionRef("bob", all)).toBeNull();
  });
  it("名字区分大小写", () => {
    expect(resolveSessionRef("Alice", all)).toBeNull();
  });
  it("前后空白忽略，空白串返回 null", () => {
    expect(resolveSessionRef("  alice ", all)).toBe(alive);
    expect(resolveSessionRef("   ", all)).toBeNull();
    expect(resolveSessionRef("", all)).toBeNull();
  });
  it("找不到返回 null", () => {
    expect(resolveSessionRef("nobody", all)).toBeNull();
  });
});
