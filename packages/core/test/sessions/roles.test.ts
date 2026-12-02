import { describe, expect, it } from "vitest";
import { buildSessionIntro } from "../../src/sessions/intro.js";
import { parseSessionRole, parseWorkflow } from "../../src/sessions/roles.js";

describe("parseSessionRole", () => {
  it("开头的设置段给出默认 agent 和模型，正文是职责", () => {
    const role = parseSessionRole(
      "开发",
      "---\nagent: antigravity-desktop\nmodel: flash\n---\n你负责实现。\n",
    );
    expect(role).toEqual({
      name: "开发",
      agent: "antigravity-desktop",
      model: "flash",
      duty: "你负责实现。",
    });
  });

  it("没有设置段时整篇都是职责，默认值为空", () => {
    expect(parseSessionRole("门禁", "  你负责把关。 ")).toEqual({
      name: "门禁",
      agent: null,
      model: null,
      duty: "你负责把关。",
    });
  });

  it("Windows 换行、开头的 BOM 和不认识的键都不碍事", () => {
    const role = parseSessionRole(
      "设计",
      "﻿---\r\nAgent: claude-code\r\ncolor: red\r\n---\r\n谈需求。",
    );
    expect(role.agent).toBe("claude-code");
    expect(role.model).toBeNull();
    expect(role.duty).toBe("谈需求。");
  });
});

describe("parseWorkflow", () => {
  it("每句开头的「角色名：」就是用到的角色，按先后去重", () => {
    const workflow = parseWorkflow(
      "标准",
      "设计：定规格，派给开发。\n开发：实现，交给门禁。\n门禁：检查。\n设计：验收。",
    );
    expect(workflow.roles).toEqual(["设计", "开发", "门禁"]);
    expect(workflow.text.startsWith("设计：定规格")).toBe(true);
  });

  it("认半角冒号和列表符号，空行和不带角色的句子跳过", () => {
    const workflow = parseWorkflow("小", "- 甲: 先做\n\n1. 乙：后做\n备注：随便写\n这一行没有角色");
    expect(workflow.roles).toEqual(["甲", "乙", "备注"]);
  });
});

describe("parseWorkflow 只认有角色文件的名字", () => {
  it("「备注：」这类句子留在原文里，不算角色", () => {
    const workflow = parseWorkflow(
      "标准",
      ["设计：派活。", "开发：实现。", "备注：门禁不通过就打回。", "参考 https://example.com"].join(
        "\n",
      ),
      new Set(["设计", "开发", "门禁"]),
    );
    expect(workflow.roles).toEqual(["设计", "开发"]);
    expect(workflow.text).toContain("备注：门禁不通过就打回。");
  });

  it("设置值两头的引号去掉", () => {
    const role = parseSessionRole(
      "甲",
      ["---", 'agent: "claude-code"', "model: 'haiku'", "---", "职责"].join("\n"),
    );
    expect(role.agent).toBe("claude-code");
    expect(role.model).toBe("haiku");
  });
});

describe("buildSessionIntro 装角色", () => {
  const base = { name: "开发-视频", id: "s2222", role: "开发", groupName: "视频", cli: "fleet" };

  it("带上职责、工作流原文和同组有谁", () => {
    const text = buildSessionIntro({
      ...base,
      duty: "你负责实现。",
      workflow: "设计：派活。\n开发：实现。",
      members: [{ name: "设计-视频", id: "s3333", role: "设计", agentLabel: "Claude Code" }],
    });
    expect(text).toContain("你的职责：\n你负责实现。");
    expect(text).toContain("这个组的工作流：\n设计：派活。\n开发：实现。");
    expect(text).toContain("- 设计-视频（s3333）：设计，Claude Code");
    expect(text.indexOf("你的职责")).toBeLessThan(text.indexOf("fleet sessions"));
  });

  it("没有角色文件、不在组里时只有名字和两条命令", () => {
    const text = buildSessionIntro({ ...base, duty: null, workflow: null, members: [] });
    expect(text).not.toContain("你的职责");
    expect(text).not.toContain("工作流");
    expect(text).not.toContain("同组还有");
    expect(text).toContain("fleet send --from s2222");
  });
});
