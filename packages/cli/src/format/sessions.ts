import type {
  MessageStatus,
  MessageView,
  SessionDetail,
  SessionState,
  SessionView,
  TurnStatus,
  TurnView,
} from "@fleet/core";
import { renderTable } from "./table.js";
import { formatClock } from "./time.js";

/** 会话名册和消息记录的文字输出。给人和模型看，都要一眼看懂。 */

const STATE_LABELS: Readonly<Record<SessionState, string>> = {
  idle: "空闲",
  busy: "在忙",
  unknown: "查不到",
};

const TURN_LABELS: Readonly<Record<TurnStatus, string>> = {
  running: "在跑",
  completed: "已完成",
  failed: "出错",
  cancelled: "已叫停",
};

const MESSAGE_LABELS: Readonly<Record<MessageStatus, string>> = {
  queued: "排队中",
  delivered: "已送达",
  failed: "没送到",
};

export function stateLabel(session: SessionView): string {
  return session.removedAt === null ? STATE_LABELS[session.state] : "已移出";
}

/** 名册表格：按项目、组排好（服务已排序）。 */
export function renderSessionTable(sessions: readonly SessionView[]): string[] {
  if (sessions.length === 0) {
    return ["名册里还没有会话"];
  }
  const rows = sessions.map((session) => [
    session.name,
    session.id,
    session.role || "-",
    session.groupName || "-",
    session.projectName,
    session.agentLabel,
    stateLabel(session),
    session.queuedCount === 0 ? "-" : String(session.queuedCount),
  ]);
  return renderTable(
    [
      { header: "名字", maxWidth: 24 },
      { header: "编号" },
      { header: "角色", maxWidth: 12 },
      { header: "组", maxWidth: 12 },
      { header: "项目", maxWidth: 20 },
      { header: "agent" },
      { header: "状态" },
      { header: "排队" },
    ],
    rows,
  );
}

export function renderSessionDetail(detail: SessionDetail, now: Date): string[] {
  const { session } = detail;
  const lines = [
    `${session.name}（${session.id}）· ${session.agentLabel} · ${stateLabel(session)}`,
    `角色：${session.role || "-"}　组：${session.groupName || "-"}　项目：${session.projectName}`,
  ];
  if (session.description !== "") {
    lines.push(`说明：${session.description}`);
  }
  lines.push(`工作目录：${session.cwd}`);
  if (session.model !== null) {
    lines.push(`模型：${session.model}`);
  }
  if (session.queuedCount > 0) {
    lines.push(`排着没送：${session.queuedCount} 条`);
  }
  lines.push(`接着聊：${detail.openHint}`);
  if (detail.turns.length > 0) {
    lines.push("", "最近几轮：");
    for (const turn of detail.turns.slice(0, 5)) {
      lines.push(`  ${formatTurnLine(turn, now)}`);
    }
  }
  if (detail.messages.length > 0) {
    lines.push("", "最近的消息：");
    for (const line of renderMessages([...detail.messages].reverse().slice(-10), now)) {
      lines.push(`  ${line}`);
    }
  }
  return lines;
}

function formatTurnLine(turn: TurnView, now: Date): string {
  const head = `第 ${turn.seq} 轮 ${TURN_LABELS[turn.status]} ${formatClock(turn.startedAt, now)}`;
  if (turn.status === "failed" && turn.errorMessage !== null) {
    return `${head}：${oneLine(turn.errorMessage)}`;
  }
  if (turn.finalText !== null && turn.finalText.trim() !== "") {
    return `${head}：${oneLine(turn.finalText)}`;
  }
  return head;
}

/** 消息按时间先后排（调用方传入的顺序就是显示顺序），每条一行抬头，下面缩进原话。 */
export function renderMessages(messages: readonly MessageView[], now: Date): string[] {
  if (messages.length === 0) {
    return ["没有消息"];
  }
  const lines: string[] = [];
  for (const message of messages) {
    const from = message.from === null ? "用户" : partyName(message.from);
    let head = `${formatClock(message.createdAt, now)}  ${from} → ${partyName(message.to)}  ${MESSAGE_LABELS[message.status]}`;
    if (message.status === "failed" && message.error !== null) {
      head += `：${message.error}`;
    }
    lines.push(head);
    for (const contentLine of message.content.split(/\r?\n/)) {
      lines.push(`    ${contentLine}`);
    }
  }
  return lines;
}

/** fleet send 发完之后的那一行。 */
export function describeSent(message: MessageView): string {
  const route = `${message.from === null ? "用户" : partyName(message.from)} → ${partyName(message.to)}`;
  switch (message.status) {
    case "delivered":
      return `已送达：${route}（消息 ${message.id}）`;
    case "queued":
      return `排队中：${route}（消息 ${message.id}），对方这一轮结束后送进去`;
    case "failed":
      return `没送到：${route}（消息 ${message.id}）：${message.error ?? "原因不明"}`;
  }
}

function partyName(party: { name: string; id: string }): string {
  return `${party.name}·${party.id}`;
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 80)}…` : flat;
}
