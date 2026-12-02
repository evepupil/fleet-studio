import { describe, expect, it } from "vitest";
import {
  defaultSessionName,
  uniqueSessionName,
  validateSessionName,
} from "../../src/sessions/naming.js";

describe("defaultSessionName", () => {
  it("有角色有组是「角色-组名」", () => {
    expect(defaultSessionName({ role: "开发", groupName: "视频", sessionId: "s2222" })).toBe(
      "开发-视频",
    );
  });
  it("只有角色用角色名", () => {
    expect(defaultSessionName({ role: "开发", groupName: "", sessionId: "s2222" })).toBe("开发");
  });
  it("只有组是「会话-组名」", () => {
    expect(defaultSessionName({ role: "", groupName: "视频", sessionId: "s2222" })).toBe(
      "会话-视频",
    );
  });
  it("都没有是「会话-编号」", () => {
    expect(defaultSessionName({ role: " ", groupName: "  ", sessionId: "s2222" })).toBe(
      "会话-s2222",
    );
  });
  it("空白换成短横", () => {
    expect(defaultSessionName({ role: " 前端  开发 ", groupName: "a b", sessionId: "s2222" })).toBe(
      "前端-开发-a-b",
    );
  });
});

describe("uniqueSessionName", () => {
  it("没被占用原样返回", () => {
    expect(uniqueSessionName("a", new Set(["b"]))).toBe("a");
  });
  it("被占用依次试 -2、-3", () => {
    expect(uniqueSessionName("a", new Set(["a"]))).toBe("a-2");
    expect(uniqueSessionName("a", new Set(["a", "a-2"]))).toBe("a-3");
  });
});

describe("validateSessionName", () => {
  it("合法名字返回 null", () => {
    expect(validateSessionName("开发-视频")).toBeNull();
  });
  it("空名字不合法", () => {
    expect(validateSessionName("")).not.toBeNull();
  });
  it("按字符数算长度，40 个可以，41 个不行", () => {
    expect(validateSessionName("字".repeat(40))).toBeNull();
    expect(validateSessionName("字".repeat(41))).not.toBeNull();
    // 每个都是两个 UTF-16 单元的字符，按码点数只有 40 个
    expect(validateSessionName("😀".repeat(40))).toBeNull();
  });
  it("不能有空白", () => {
    expect(validateSessionName("a b")).not.toBeNull();
    expect(validateSessionName("a\nb")).not.toBeNull();
  });
  it("不能以短横开头（会被当成命令行选项）", () => {
    expect(validateSessionName("-x")).not.toBeNull();
    expect(validateSessionName("a-x")).toBeNull();
  });
  it("不能有方括号和中点", () => {
    expect(validateSessionName("a[b")).not.toBeNull();
    expect(validateSessionName("a]b")).not.toBeNull();
    expect(validateSessionName("a·b")).not.toBeNull();
  });
  it("不能长得像会话编号或苦工编号，不分大小写", () => {
    expect(validateSessionName("s3f9k")).not.toBeNull();
    expect(validateSessionName("S3F9K")).not.toBeNull();
    expect(validateSessionName("w7k2mq")).not.toBeNull();
  });
  it("长度或字母表对不上的不算像编号", () => {
    expect(validateSessionName("s3f9k2")).toBeNull();
    expect(validateSessionName("s3f9")).toBeNull();
    expect(validateSessionName("s3f9l")).toBeNull();
  });
  it("不能叫「用户」", () => {
    expect(validateSessionName("用户")).not.toBeNull();
  });
});
