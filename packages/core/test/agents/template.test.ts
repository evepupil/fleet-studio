import { describe, expect, it } from "vitest";
import { CLAUDE_CODE_AGENT } from "../../src/agents/builtin.js";
import { buildCliTurnArgs, renderOpenHint, renderTemplate } from "../../src/agents/template.js";
import { FleetError } from "../../src/domain/errors.js";
import { session } from "../sessions/fixtures.js";

describe("renderTemplate", () => {
  it("替换占位符", () => {
    expect(renderTemplate("{name}:{cwd}", { name: "a", cwd: "/x" })).toBe("a:/x");
  });
  it("没有占位符原样返回", () => {
    expect(renderTemplate("-p", {})).toBe("-p");
  });
  it("不认识的占位符抛错", () => {
    expect(() => renderTemplate("{bogus}", { name: "a" })).toThrow(FleetError);
  });
  it("缺值的占位符抛错", () => {
    expect(() => renderTemplate("{model}", { name: "a" })).toThrow(FleetError);
  });
});

describe("buildCliTurnArgs", () => {
  const input = {
    isFirst: true,
    sessionRef: "uuid-1",
    name: "开发",
    prompt: "你好",
    model: null,
    cwd: "/work",
  };

  it("第一轮用建会话参数", () => {
    const args = buildCliTurnArgs(CLAUDE_CODE_AGENT, input);
    expect(args).toEqual([
      "-p",
      "--session-id",
      "uuid-1",
      "-n",
      "开发",
      "--dangerously-skip-permissions",
      "--output-format",
      "json",
      "你好",
    ]);
  });
  it("之后的轮次用 resume 参数", () => {
    const args = buildCliTurnArgs(CLAUDE_CODE_AGENT, { ...input, isFirst: false });
    expect(args.slice(0, 3)).toEqual(["-p", "--resume", "uuid-1"]);
    expect(args.at(-1)).toBe("你好");
  });
  it("指定了模型才在最前面加模型参数", () => {
    const withModel = buildCliTurnArgs(CLAUDE_CODE_AGENT, { ...input, model: "sonnet" });
    expect(withModel.slice(0, 3)).toEqual(["--model", "sonnet", "-p"]);
    expect(buildCliTurnArgs(CLAUDE_CODE_AGENT, input)).not.toContain("--model");
  });
  it("第一轮没有会话编号时抛错", () => {
    expect(() => buildCliTurnArgs(CLAUDE_CODE_AGENT, { ...input, sessionRef: null })).toThrow(
      FleetError,
    );
  });
});

describe("renderOpenHint", () => {
  it("会话编号还没有时提示稍后再看", () => {
    expect(renderOpenHint(CLAUDE_CODE_AGENT, session({ agentRef: null }))).toContain("还没建好");
  });
  it("写出打开办法", () => {
    expect(renderOpenHint(CLAUDE_CODE_AGENT, session({ agentRef: "uuid-1", cwd: "/work" }))).toBe(
      "在 /work 运行：claude --resume uuid-1",
    );
  });
  it("带存档环境变量时附在后面", () => {
    const hint = renderOpenHint(
      CLAUDE_CODE_AGENT,
      session({ agentRef: "uuid-1", agentEnv: { CLAUDE_CONFIG_DIR: "D:/c", A: "b" } }),
    );
    expect(hint).toContain("（环境变量 CLAUDE_CONFIG_DIR=D:/c，A=b）");
  });
});
