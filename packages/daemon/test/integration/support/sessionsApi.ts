/**
 * 第四版会话接口的最小封装：建会话、发消息、看名册和消息记录、叫停、移出。
 * 和 api.ts 一样只通过 HTTP 接口说话，响应体类型不收紧，由测试断言具体字段。
 */
import { API_PATHS } from "@fleet/core";
import { type FakeClaudeCall, readFakeClaudeCalls } from "@fleet/testkit";
import type { Harness } from "./harness.js";
import { readJsonBody } from "./http.js";

/** 人在终端里敲的命令给的线索：明确写了「用户」。 */
export const FROM_USER = {
  explicit: "用户",
  fleetSessionId: null,
  agentRefs: [],
  insideAgent: false,
};

export function fromSession(ref: string) {
  return { explicit: ref, fleetSessionId: null, agentRefs: [], insideAgent: true };
}

export interface CreateOptions {
  name?: string;
  role?: string;
  group?: string;
  firstMessage?: string;
  agentEnv?: Record<string, string>;
}

export async function createSession(harness: Harness, options: CreateOptions = {}) {
  const response = await harness.fetchWithToken(API_PATHS.sessions, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      agent: "claude-code",
      projectPath: harness.projectDir,
      cwd: harness.projectDir,
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.role === undefined ? {} : { role: options.role }),
      ...(options.group === undefined ? {} : { groupName: options.group }),
      ...(options.firstMessage === undefined ? {} : { firstMessage: options.firstMessage }),
      ...(options.agentEnv === undefined ? {} : { agentEnv: options.agentEnv }),
      from: FROM_USER,
    }),
  });
  if (response.status !== 201) {
    throw new Error(`建会话失败：HTTP ${response.status}，${await response.text()}`);
  }
  return readJsonBody(response);
}

/** 发消息；返回状态码和响应体，失败的情况也要能断言。 */
export async function postMessage(harness: Harness, to: string, content: string, from: unknown) {
  const response = await harness.fetchWithToken(API_PATHS.messages, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ to, content, from }),
  });
  return { status: response.status, body: await readJsonBody(response) };
}

export async function getSession(harness: Harness, ref: string) {
  const response = await harness.fetch(API_PATHS.session(ref));
  return readJsonBody(response);
}

export async function listSessions(harness: Harness) {
  return readJsonBody(await harness.fetch(API_PATHS.sessions));
}

export async function listMessages(harness: Harness, query = "") {
  return readJsonBody(await harness.fetch(`${API_PATHS.messages}${query}`));
}

export async function stopSession(harness: Harness, ref: string) {
  const response = await harness.fetchWithToken(API_PATHS.sessionStop(ref), { method: "POST" });
  return { status: response.status, body: await readJsonBody(response) };
}

export async function removeSession(harness: Harness, ref: string) {
  const response = await harness.fetchWithToken(API_PATHS.session(ref), { method: "DELETE" });
  return { status: response.status, body: await readJsonBody(response) };
}

/** 假 Claude Code 给某条会话（按工具里的会话编号）收到的每一段话。 */
export function callsFor(harness: Harness, agentRef: string): FakeClaudeCall[] {
  return readFakeClaudeCalls(harness.fakeClaudeState).filter(
    (call) => call.sessionRef === agentRef,
  );
}

export interface GroupOptions {
  workflow?: string;
  agents?: Record<string, string>;
  models?: Record<string, string>;
}

/** 一句话建组；返回状态码和响应体，冲突的情况也要能断言。 */
export async function createGroup(harness: Harness, groupName: string, options: GroupOptions = {}) {
  const response = await harness.fetchWithToken(API_PATHS.groups, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      projectPath: harness.projectDir,
      cwd: harness.projectDir,
      groupName,
      ...(options.workflow === undefined ? {} : { workflow: options.workflow }),
      ...(options.agents === undefined ? {} : { agents: options.agents }),
      ...(options.models === undefined ? {} : { models: options.models }),
    }),
  });
  return { status: response.status, body: await readJsonBody(response) };
}

/** 在某个工具的会话里运行 register 时，命令行带上来的身份线索。 */
export function insideClaude(ref: string) {
  return {
    explicit: null,
    fleetSessionId: null,
    agentRefs: [{ agent: "claude-code", ref }],
    insideAgent: true,
  };
}

export async function registerSession(
  harness: Harness,
  from: unknown,
  options: { name?: string; role?: string; group?: string } = {},
) {
  const response = await harness.fetchWithToken(API_PATHS.sessionRegister, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      from,
      projectPath: harness.projectDir,
      cwd: harness.projectDir,
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.role === undefined ? {} : { role: options.role }),
      ...(options.group === undefined ? {} : { groupName: options.group }),
    }),
  });
  return { status: response.status, body: await readJsonBody(response) };
}

export async function inbox(harness: Harness, me: unknown, waitSec = 0) {
  const response = await harness.fetchWithToken(API_PATHS.inbox, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ me, waitSec }),
  });
  return { status: response.status, body: await readJsonBody(response) };
}
