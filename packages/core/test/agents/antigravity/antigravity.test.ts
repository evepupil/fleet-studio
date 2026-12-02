import { describe, expect, it } from "vitest";
import {
  type AntigravityHub,
  parseAntigravityHub,
  pickLiveHub,
} from "../../../src/agents/antigravity/hub.js";
import {
  type AntigravityProject,
  fileUriToPath,
  parseAntigravityProject,
  pickAntigravityProject,
} from "../../../src/agents/antigravity/projects.js";
import { parseTrajectorySummaries } from "../../../src/agents/antigravity/summaries.js";
import { summarizeTranscript } from "../../../src/agents/antigravity/transcript.js";

describe("parseTrajectorySummaries", () => {
  it("IDLE 是空闲，RUNNING、BUSY、CANCELING 是在跑", () => {
    const map = parseTrajectorySummaries({
      trajectorySummaries: {
        a: { status: "CASCADE_RUN_STATUS_IDLE", stepCount: 3 },
        b: { status: "CASCADE_RUN_STATUS_RUNNING", stepCount: 4 },
        c: { status: "CASCADE_RUN_STATUS_BUSY" },
        d: { status: "CASCADE_RUN_STATUS_CANCELING" },
      },
    });
    expect(map.get("a")?.status).toBe("idle");
    expect(map.get("b")?.status).toBe("running");
    expect(map.get("c")?.status).toBe("running");
    expect(map.get("d")?.status).toBe("running");
    expect(map.get("a")?.stepCount).toBe(3);
  });
  it("缺 stepCount 记 0，停止原因没有为 null", () => {
    const map = parseTrajectorySummaries({
      trajectorySummaries: {
        a: { status: "CASCADE_RUN_STATUS_IDLE", latestExecutorTerminationReason: "R" },
        b: {},
      },
    });
    expect(map.get("a")).toEqual({ status: "idle", stepCount: 0, terminationReason: "R" });
    expect(map.get("b")).toEqual({ status: "idle", stepCount: 0, terminationReason: null });
  });
  it("读不懂返回空表", () => {
    expect(parseTrajectorySummaries("x").size).toBe(0);
    expect(parseTrajectorySummaries(null).size).toBe(0);
    expect(parseTrajectorySummaries({ trajectorySummaries: [] }).size).toBe(0);
    expect(parseTrajectorySummaries({ trajectorySummaries: { a: 1 } }).size).toBe(0);
  });
});

describe("summarizeTranscript", () => {
  const lines = [
    JSON.stringify({ step_index: 0, type: "USER_INPUT", content: "问" }),
    JSON.stringify({
      step_index: 1,
      type: "PLANNER_RESPONSE",
      content: "旧回复",
      input_tokens: 10,
      output_tokens: 1,
      cache_read_tokens: 5,
    }),
    JSON.stringify({
      step_index: 3,
      type: "PLANNER_RESPONSE",
      content: "新回复一",
      input_tokens: 20,
      output_tokens: 2,
      cache_read_tokens: 7,
    }),
    "garbage",
    JSON.stringify({ step_index: 4, type: "GENERIC", content: "不算" }),
    JSON.stringify({
      step_index: 5,
      type: "PLANNER_RESPONSE",
      content: "  ",
      input_tokens: 30,
      output_tokens: 3,
    }),
  ];

  it("只算 fromStep 之后的 PLANNER_RESPONSE，最后一段非空内容是 finalText", () => {
    const result = summarizeTranscript(lines, 2);
    expect(result.finalText).toBe("新回复一");
    expect(result.usage.inputTokens).toBe(50);
    expect(result.usage.outputTokens).toBe(5);
    expect(result.usage.cacheReadTokens).toBe(7);
    expect(result.usage.totalTokens).toBe(62);
  });
  it("fromStep 为 null 时从头算", () => {
    const result = summarizeTranscript(lines, null);
    expect(result.usage.inputTokens).toBe(60);
  });
  it("fromStep 恰好等于步号时算在内", () => {
    expect(summarizeTranscript(lines, 3).finalText).toBe("新回复一");
  });
  it("没有符合的步骤时 finalText 为 null", () => {
    expect(summarizeTranscript(lines, 99).finalText).toBeNull();
  });
});

describe("antigravity projects", () => {
  it("fileUriToPath 处理 Windows 盘符和普通路径", () => {
    expect(fileUriToPath("file:///c%3A/code/fleet-studio")).toBe("c:/code/fleet-studio");
    expect(fileUriToPath("file:///home/a")).toBe("/home/a");
    expect(fileUriToPath("http://x")).toBeNull();
  });

  it("parseAntigravityProject 同时读 gitFolder.folderUri 和 folderUri", () => {
    const project = parseAntigravityProject({
      id: "p1",
      name: "P",
      projectResources: {
        resources: [
          { gitFolder: { folderUri: "file:///c%3A/a" } },
          { folderUri: "file:///c%3A/b" },
          { folderUri: "http://bad" },
          "junk",
        ],
      },
    });
    expect(project).toEqual({ id: "p1", name: "P", folders: ["c:/a", "c:/b"] });
  });
  it("没有名字时用编号，没有编号返回 null", () => {
    expect(parseAntigravityProject({ id: "p1" })).toEqual({ id: "p1", name: "p1", folders: [] });
    expect(parseAntigravityProject({ name: "x" })).toBeNull();
    expect(parseAntigravityProject(null)).toBeNull();
  });

  const outer: AntigravityProject = { id: "outer", name: "outer", folders: ["c:/code"] };
  const inner: AntigravityProject = {
    id: "inner",
    name: "inner",
    folders: ["C:\\Code\\Fleet-Studio\\"],
  };
  it("挑包含 cwd 的目录最深的项目，不分大小写和斜杠方向", () => {
    expect(pickAntigravityProject([outer, inner], "c:\\code\\fleet-studio\\packages")?.id).toBe(
      "inner",
    );
    expect(pickAntigravityProject([inner, outer], "C:/code/other")?.id).toBe("outer");
  });
  it("cwd 恰好等于项目目录也算包含", () => {
    expect(pickAntigravityProject([outer], "C:/Code")?.id).toBe("outer");
  });
  it("前缀相同但不是子目录不算", () => {
    expect(pickAntigravityProject([outer], "c:/code-other")).toBeNull();
  });
  it("没有包含的返回 null", () => {
    expect(pickAntigravityProject([outer], "d:/x")).toBeNull();
  });
});

describe("antigravity hub", () => {
  it("parseAntigravityHub 要求 pid、httpPort、csrfToken", () => {
    expect(parseAntigravityHub({ pid: 1, httpPort: 2, csrfToken: "t", extra: 1 })).toEqual({
      pid: 1,
      httpPort: 2,
      csrfToken: "t",
    });
    expect(parseAntigravityHub({ httpPort: 2, csrfToken: "t" })).toBeNull();
    expect(parseAntigravityHub({ pid: 1, csrfToken: "t" })).toBeNull();
    expect(parseAntigravityHub({ pid: 1, httpPort: 2 })).toBeNull();
    expect(parseAntigravityHub({ pid: 1, httpPort: 2, csrfToken: "" })).toBeNull();
    expect(parseAntigravityHub("x")).toBeNull();
  });
  it("pickLiveHub 取最后一个还活着的", () => {
    const hubs: AntigravityHub[] = [
      { pid: 1, httpPort: 10, csrfToken: "a" },
      { pid: 2, httpPort: 20, csrfToken: "b" },
      { pid: 3, httpPort: 30, csrfToken: "c" },
    ];
    expect(pickLiveHub(hubs, new Set([1, 2]))?.httpPort).toBe(20);
    expect(pickLiveHub(hubs, new Set([9]))).toBeNull();
    expect(pickLiveHub([], new Set([1]))).toBeNull();
  });
});
