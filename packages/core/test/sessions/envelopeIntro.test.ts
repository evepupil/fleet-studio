import { describe, expect, it } from "vitest";
import { formatEnvelope, joinEnvelopes } from "../../src/sessions/envelope.js";
import { buildFirstTurnPrompt, buildSessionIntro } from "../../src/sessions/intro.js";

describe("formatEnvelope", () => {
  it("用户发的以「[用户]」开头", () => {
    expect(formatEnvelope(null, "你好")).toBe("[用户] 你好");
  });
  it("会话发的带名字和编号，原话不改", () => {
    expect(formatEnvelope({ name: "开发", id: "s2222" }, "  多行\n原话 ")).toBe(
      "[开发 · s2222]   多行\n原话 ",
    );
  });
  it("joinEnvelopes 隔一个空行", () => {
    expect(joinEnvelopes(["a", "b", "c"])).toBe("a\n\nb\n\nc");
  });
});

describe("buildSessionIntro", () => {
  const base = { name: "开发", id: "s2222", role: "", groupName: "", cli: "fleet" };

  it("写出名字和编号", () => {
    const text = buildSessionIntro(base);
    expect(text).toContain("名字「开发」");
    expect(text).toContain("编号 s2222");
  });
  it("角色和组为空时不写", () => {
    const text = buildSessionIntro(base);
    expect(text).not.toContain("角色");
    expect(text).not.toContain("组「");
  });
  it("有角色和组时写出来", () => {
    const text = buildSessionIntro({ ...base, role: "开发", groupName: "视频" });
    expect(text).toContain("角色「开发」");
    expect(text).toContain("组「视频」");
  });
  it("两条命令都带 cli 前缀", () => {
    const text = buildSessionIntro({ ...base, cli: "fleet --home D:/x" });
    expect(text).toContain("fleet --home D:/x sessions");
    expect(text).toContain("fleet --home D:/x send --from s2222");
  });
});

describe("buildFirstTurnPrompt", () => {
  it("有第一句话时接在开场后面隔一个空行", () => {
    expect(buildFirstTurnPrompt("开场", "开工")).toBe("开场\n\n开工");
  });
  it("没有或只有空白时，开场后面说明现在还没有任务", () => {
    expect(buildFirstTurnPrompt("开场", null)).toBe("开场\n\n现在还没有交给你的任务。");
    expect(buildFirstTurnPrompt("开场", "  \n")).toBe("开场\n\n现在还没有交给你的任务。");
  });
});
