import type { Usage } from "../../domain/usage.js";
import type { CliOutputSpec, OutputPick } from "../description.js";
import type { CliTurnResult } from "./types.js";

/**
 * 按描述文件读命令行类 agent 这一轮的输出（description.ts 的 output 一段）。
 * 输出先拆成「事件」：json-object 取整段（混着别的行时取最后一个能解析的 JSON 对象），
 * json-lines 每行一个。每一项要读的东西都是「在满足条件的事件里，取某个字段」。
 * 对任何输入都不抛异常；一个事件都读不出来时按失败处理，原因取标准错误的最后一行。
 */
export function parseCliOutput(spec: CliOutputSpec, stdout: string, stderr: string): CliTurnResult {
  const events = spec.format === "json-object" ? lastObject(stdout) : jsonLines(stdout);
  if (events.length === 0) {
    return {
      sessionRef: null,
      finalText: null,
      ok: false,
      usage: emptyUsage(),
      errorMessage: tailLine(stderr) ?? tailLine(stdout) ?? "没有输出结果",
    };
  }
  const ok =
    spec.okWhen === undefined || events.some((event) => matches(event, spec.okWhen?.match ?? {}));
  const sessionRef = spec.sessionRef === undefined ? null : pickString(events, spec.sessionRef);
  const finalText = spec.finalText === undefined ? null : pickString(events, spec.finalText);
  let errorMessage: string | null = null;
  if (!ok) {
    for (const pick of spec.errorText) {
      errorMessage = pickString(events, pick);
      if (errorMessage !== null && errorMessage.trim() !== "") {
        break;
      }
    }
    errorMessage = errorMessage ?? tailLine(stderr) ?? "这一轮没有正常收尾";
  }
  return { sessionRef, finalText, ok, usage: readUsage(spec, events), errorMessage };
}

/**
 * 读「哪些会话正被人开着」：输出是一个 JSON 数组，每项在 refPath 处是会话编号。
 * 读不懂就当作没人开着（返回空集合），不挡送话。
 */
export function parseOpenCheckOutput(refPath: string, stdout: string): Set<string> {
  const open = new Set<string>();
  let value: unknown;
  try {
    value = JSON.parse(stdout.trim());
  } catch {
    return open;
  }
  if (!Array.isArray(value)) {
    return open;
  }
  for (const item of value) {
    const ref = getPath(item, refPath);
    if (typeof ref === "string" && ref !== "") {
      open.add(ref);
    }
  }
  return open;
}

function readUsage(spec: CliOutputSpec, events: readonly unknown[]): Usage {
  const usage = spec.usage;
  const cacheReadTokens = pickCount(events, usage.cacheReadTokens);
  const reportedInput = pickCount(events, usage.inputTokens);
  // 输入数里已经含了缓存读取的，减掉，合计时缓存读取只算一遍。
  const inputTokens = usage.inputIncludesCache
    ? Math.max(0, reportedInput - cacheReadTokens)
    : reportedInput;
  const outputTokens = pickCount(events, usage.outputTokens);
  const cacheWriteTokens = pickCount(events, usage.cacheWriteTokens);
  const cost = usage.costUsd === undefined ? undefined : pickValue(events, usage.costUsd);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    costUsd: typeof cost === "number" && Number.isFinite(cost) ? cost : null,
  };
}

function pickValue(events: readonly unknown[], pick: OutputPick): unknown {
  const candidates = events.filter((event) => matches(event, pick.match));
  const ordered = pick.which === "first" ? candidates : [...candidates].reverse();
  for (const event of ordered) {
    const value = getPath(event, pick.path);
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function pickString(events: readonly unknown[], pick: OutputPick): string | null {
  const value = pickValue(events, pick);
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function pickCount(events: readonly unknown[], pick: OutputPick | undefined): number {
  if (pick === undefined) {
    return 0;
  }
  const value = pickValue(events, pick);
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 事件里每个条件路径上的值都相等才算满足。 */
function matches(
  event: unknown,
  match: Readonly<Record<string, string | number | boolean>>,
): boolean {
  return Object.entries(match).every(([path, expected]) => getPath(event, path) === expected);
}

/** 按「a.b.c」取值；中途不是对象就是 undefined。 */
export function getPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    current = Object.entries(current).find(([name]) => name === key)?.[1];
  }
  return current;
}

function lastObject(text: string): unknown[] {
  const whole = tryParseObject(text.trim());
  if (whole !== undefined) {
    return [whole];
  }
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const parsed = tryParseObject((lines[i] ?? "").trim());
    if (parsed !== undefined) {
      return [parsed];
    }
  }
  return [];
}

function jsonLines(text: string): unknown[] {
  const events: unknown[] = [];
  for (const line of text.split(/\r?\n/)) {
    const parsed = tryParseObject(line.trim());
    if (parsed !== undefined) {
      events.push(parsed);
    }
  }
  return events;
}

function tryParseObject(text: string): unknown {
  if (!text.startsWith("{")) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function tailLine(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const last = lines[lines.length - 1];
  return last === undefined ? null : last.slice(0, 500);
}

function emptyUsage(): Usage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    costUsd: null,
  };
}
