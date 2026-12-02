import { describe, expect, it } from "vitest";
import { parseCliAgentFile } from "../../src/agents/description.js";
import { repoAgent } from "./repoAgents.js";

const MINIMAL = {
  id: "demo",
  label: "示例",
  kind: "cli",
  command: "demo",
  createArgs: ["--session", "{sessionRef}", "{prompt}"],
  resumeArgs: ["--resume", "{sessionRef}", "{prompt}"],
  sessionRef: "generated",
  output: { format: "json-object" },
  openHint: "demo --resume {sessionRef}",
};

describe("agent 描述文件", () => {
  it("仓库自带的三份都合格，默认值补齐", () => {
    for (const id of ["claude-code", "codex", "agy"]) {
      const spec = repoAgent(id);
      expect(spec.id).toBe(id);
      expect(spec.midTurnDelivery).toBe(false);
    }
    expect(repoAgent("codex").npmPackage).toEqual({ name: "@openai/codex", bin: "codex" });
    expect(repoAgent("agy").openCheck).toBeNull();
  });

  it("最小的一份就能用", () => {
    const parsed = parseCliAgentFile(MINIMAL);
    expect(parsed.ok).toBe(true);
  });

  it("不认识的占位符、续不上会话、自己生成编号却没交给工具，都说清原因", () => {
    const bad = parseCliAgentFile({ ...MINIMAL, createArgs: ["{sessionRef}", "{promt}"] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error).toContain("{promt}");
    }
    const noResume = parseCliAgentFile({ ...MINIMAL, resumeArgs: ["{prompt}"] });
    expect(noResume.ok).toBe(false);
    const noHandOver = parseCliAgentFile({ ...MINIMAL, createArgs: ["{prompt}"] });
    expect(noHandOver.ok).toBe(false);
  });

  it("编号从输出里取时，输出那一段要写明从哪取", () => {
    const parsed = parseCliAgentFile({
      ...MINIMAL,
      sessionRef: "output",
      createArgs: ["{prompt}"],
    });
    expect(parsed.ok).toBe(false);
  });

  it("每处模板只能用那里拿得到值的占位符", () => {
    expect(
      parseCliAgentFile({
        ...MINIMAL,
        createArgs: ["{sessionRef}", "--model", "{model}", "{prompt}"],
      }).ok,
    ).toBe(false);
    expect(
      parseCliAgentFile({
        ...MINIMAL,
        sessionRef: "output",
        createArgs: ["--id", "{sessionRef}", "{prompt}"],
        output: { format: "json-object", sessionRef: { path: "id" } },
      }).ok,
    ).toBe(false);
    expect(parseCliAgentFile({ ...MINIMAL, openHint: "demo {prompt}" }).ok).toBe(false);
    expect(parseCliAgentFile({ ...MINIMAL, modelArgs: ["{modelArgs}"] }).ok).toBe(false);
    expect(parseCliAgentFile({ ...MINIMAL, modelArgs: ["--model", "{model}"] }).ok).toBe(true);
  });

  it("命令行类的不能声称能中途接话", () => {
    expect(parseCliAgentFile({ ...MINIMAL, midTurnDelivery: true }).ok).toBe(false);
  });
});
