import { describe, expect, it } from "vitest";
import { parseCliOutput, parseOpenCheckOutput } from "../../../src/agents/parsers/cliOutput.js";
import { repoAgent } from "../repoAgents.js";

const claude = repoAgent("claude-code");
const codex = repoAgent("codex");
const agy = repoAgent("agy");

/** 2026-12-02 真实抓到的 claude -p --output-format json 输出（删掉了用不上的字段） */
const CLAUDE_STDOUT =
  '{"duration_api_ms":2620,"stop_reason":"end_turn","session_id":"3ae6c648-a9b6-4c38-917f-3b87b12b0ace","total_cost_usd":0.0098163,"usage":{"input_tokens":2,"cache_creation_input_tokens":49068,"cache_read_input_tokens":0,"output_tokens":5},"is_error":false,"num_turns":1,"subtype":"success","result":"记住了","type":"result"}';

/** 照 2026-12-02 codex exec --json 的真实事件顺序造的（开头几条是配置警告，不代表失败） */
const CODEX_STDOUT = [
  '{"type":"thread.started","thread_id":"01a23503-a06e-7941-bbb3-8239923d502e"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"unknown config key"}}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"正在运行。"}}',
  '{"type":"item.completed","item":{"id":"item_2","type":"command_execution","command":"x","exit_code":0}}',
  '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"做完了"}}',
  '{"type":"turn.completed","usage":{"input_tokens":52157,"cached_input_tokens":21376,"output_tokens":225}}',
].join("\n");

/** 照 2026-12-02 agy --output-format json 的真实输出造的 */
const AGY_STDOUT =
  '{"conversation_id":"f4ce09f0-f8b9-49a0-acbd-6fcc89fbafcd","status":"SUCCESS","response":"好","duration_seconds":3.2,"num_turns":1,"usage":{"input_tokens":19446,"output_tokens":293,"thinking_tokens":41,"cache_read_tokens":14976,"total_tokens":19739}}';

describe("按描述文件读 Claude Code 的输出", () => {
  it("真实输出：会话号、最后一段话、正常收尾、用量和费用", () => {
    const result = parseCliOutput(claude.output, CLAUDE_STDOUT, "");
    expect(result).toEqual({
      sessionRef: "3ae6c648-a9b6-4c38-917f-3b87b12b0ace",
      finalText: "记住了",
      ok: true,
      errorMessage: null,
      usage: {
        inputTokens: 2,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 49068,
        totalTokens: 49075,
        costUsd: 0.0098163,
      },
    });
  });

  it("--resume 找不到会话：标准输出是空的，原因取标准错误最后一行", () => {
    const result = parseCliOutput(
      claude.output,
      "",
      "No conversation found with session ID: 00000000-0000-4000-8000-000000000000\n",
    );
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe(
      "No conversation found with session ID: 00000000-0000-4000-8000-000000000000",
    );
  });

  it("is_error 为真时算出错，说明取 result", () => {
    const result = parseCliOutput(
      claude.output,
      '{"session_id":"x","is_error":true,"result":"API Error: 529","subtype":"error"}',
      "",
    );
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe("API Error: 529");
  });

  it("前面混着警告行时取最后一个 JSON 对象", () => {
    expect(parseCliOutput(claude.output, `warning: x\n${CLAUDE_STDOUT}\n`, "").finalText).toBe(
      "记住了",
    );
  });
});

describe("按描述文件读 Codex 命令行的逐行事件", () => {
  it("线程号取第一个 thread.started，最后一段话取最后一个 agent_message，用量取 turn.completed", () => {
    const result = parseCliOutput(codex.output, CODEX_STDOUT, "");
    expect(result.sessionRef).toBe("01a23503-a06e-7941-bbb3-8239923d502e");
    expect(result.finalText).toBe("做完了");
    expect(result.ok).toBe(true);
    // Codex 报的输入已经含缓存读取，减掉之后合计时缓存只算一遍
    expect(result.usage.inputTokens).toBe(52157 - 21376);
    expect(result.usage.totalTokens).toBe(52157 + 225);
    expect(result.usage.cacheReadTokens).toBe(21376);
    expect(result.usage.outputTokens).toBe(225);
  });

  it("开头的配置警告（item.completed 里的 error）不算失败；没有 turn.completed 才算", () => {
    const failed = parseCliOutput(
      codex.output,
      [
        '{"type":"thread.started","thread_id":"t1"}',
        '{"type":"turn.started"}',
        '{"type":"turn.failed","error":{"message":"model not found"}}',
      ].join("\n"),
      "",
    );
    expect(failed.ok).toBe(false);
    expect(failed.errorMessage).toBe("model not found");
    expect(failed.sessionRef).toBe("t1");
  });
});

describe("按描述文件读反重力命令行的输出", () => {
  it("对话号、回复、SUCCESS 算正常收尾", () => {
    const result = parseCliOutput(agy.output, AGY_STDOUT, "");
    expect(result.sessionRef).toBe("f4ce09f0-f8b9-49a0-acbd-6fcc89fbafcd");
    expect(result.finalText).toBe("好");
    expect(result.ok).toBe(true);
    expect(result.usage.cacheReadTokens).toBe(14976);
  });

  it("status 不是 SUCCESS 算出错", () => {
    const result = parseCliOutput(
      agy.output,
      '{"conversation_id":"c","status":"ERROR","response":"quota"}',
      "",
    );
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe("quota");
  });
});

describe("parseOpenCheckOutput", () => {
  it("从数组每一项的 refPath 处取会话号；读不懂就当没人开着", () => {
    const stdout = JSON.stringify([
      { kind: "interactive", sessionId: "aaa" },
      { kind: "background", sessionId: "bbb" },
      { kind: "interactive" },
    ]);
    expect(parseOpenCheckOutput("sessionId", stdout)).toEqual(new Set(["aaa", "bbb"]));
    expect(parseOpenCheckOutput("sessionId", "not json").size).toBe(0);
    expect(parseOpenCheckOutput("sessionId", '{"sessionId":"a"}').size).toBe(0);
  });
});
