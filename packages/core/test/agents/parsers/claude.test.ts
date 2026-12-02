import { describe, expect, it } from "vitest";
import { parseClaudeAgentsJson } from "../../../src/agents/parsers/claudeAgents.js";
import { parseClaudeJsonOutput } from "../../../src/agents/parsers/claudeJson.js";

const REAL_STDOUT =
  '{"duration_api_ms":2620,"stop_reason":"end_turn","session_id":"3ae6c648-a9b6-4c38-917f-3b87b12b0ace","total_cost_usd":0.0098163,"usage":{"input_tokens":2,"cache_creation_input_tokens":49068,"cache_read_input_tokens":0,"output_tokens":5},"is_error":false,"num_turns":1,"subtype":"success","result":"记住了","type":"result"}';

describe("parseClaudeJsonOutput", () => {
  it("读真实输出", () => {
    const result = parseClaudeJsonOutput(REAL_STDOUT, "");
    expect(result).toEqual({
      sessionRef: "3ae6c648-a9b6-4c38-917f-3b87b12b0ace",
      finalText: "记住了",
      ok: true,
      usage: {
        inputTokens: 2,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 49068,
        totalTokens: 49075,
        costUsd: 0.0098163,
      },
      errorMessage: null,
    });
  });

  it("stdout 为空时取 stderr 最后一行作为失败原因", () => {
    const result = parseClaudeJsonOutput(
      "",
      "No conversation found with session ID: 00000000-0000-4000-8000-000000000000\n",
    );
    expect(result.ok).toBe(false);
    expect(result.sessionRef).toBeNull();
    expect(result.errorMessage).toBe(
      "No conversation found with session ID: 00000000-0000-4000-8000-000000000000",
    );
  });

  it("stdout 和 stderr 都空时给默认原因", () => {
    const result = parseClaudeJsonOutput("", "");
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe("没有输出结果");
  });

  it("is_error 为 true 时失败，原因取 result", () => {
    const stdout = JSON.stringify({ is_error: true, result: "炸了", subtype: "error_x" });
    const result = parseClaudeJsonOutput(stdout, "");
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe("炸了");
  });

  it("is_error 为 true 且没有 result 时用 subtype", () => {
    const result = parseClaudeJsonOutput(
      JSON.stringify({ is_error: true, subtype: "error_x" }),
      "",
    );
    expect(result.errorMessage).toBe("error_x");
  });

  it("JSON 前面混着警告行也能读", () => {
    const result = parseClaudeJsonOutput(`warning: something\n${REAL_STDOUT}\n`, "");
    expect(result.ok).toBe(true);
    expect(result.finalText).toBe("记住了");
  });

  it("没有 usage 和费用时记零和 null", () => {
    const result = parseClaudeJsonOutput('{"session_id":"x","result":"hi"}', "");
    expect(result.usage.totalTokens).toBe(0);
    expect(result.usage.costUsd).toBeNull();
  });
});

describe("parseClaudeAgentsJson", () => {
  it("收集所有 sessionId", () => {
    const stdout = JSON.stringify([
      { kind: "interactive", sessionId: "aaa", cwd: "/x" },
      { kind: "background", sessionId: "bbb" },
      { kind: "background" },
      { kind: "interactive", sessionId: "" },
      "junk",
      null,
    ]);
    expect(parseClaudeAgentsJson(`${stdout}\n`)).toEqual(new Set(["aaa", "bbb"]));
  });
  it("读不懂返回空集合", () => {
    expect(parseClaudeAgentsJson("not json").size).toBe(0);
    expect(parseClaudeAgentsJson('{"sessionId":"a"}').size).toBe(0);
    expect(parseClaudeAgentsJson("").size).toBe(0);
  });
});
