import { ENVELOPE_SEPARATOR, joinEnvelopes } from "./envelope.js";

/**
 * 送达规划（需求 W2.3）。照工具自带的做法来：
 * - 工具自己能在会话干活中途接话的（反重力桌面端），实时送，一条一送，对方忙也送，让它自己插到下一步；
 * - 中途接不了话的（一轮一个进程的 Claude Code），对方没在跑就开一轮送进去；在跑就排着，
 *   等这一轮结束，把排着的几条合成一段一次送，省得每条都叫醒一次、每次重读整段上下文。
 *   合成时每条保持自己的「[名字 · 编号] 原话」，只在两条之间拆，单条再长也整条送。
 *
 * 纯函数：服务层把「谁在忙」「现在本机跑着几个进程」算好传进来，这里只决定这一刻送哪几条、怎么合。
 */

/** 一条消息正文最长几个字。超过的在发送时就拒绝，让发送者把长内容写进文件再发路径。 */
export const MESSAGE_MAX_CHARS = 20_000;

/**
 * 合成一段时最多凑到几个字（超过就留到下一轮）。Windows 整条命令行上限约 32767 个字符，
 * 送话的全文要作为一个参数交给工具，给其余参数留出余量。
 */
export const TURN_PROMPT_MAX_CHARS = 24_000;

/**
 * 一段话作为一个命令行参数交给工具时大约占多少字符：Windows 上参数里的双引号和反斜杠
 * 都要转义，各多占一个。按这个数算上限，满是引号的消息也不会撑破命令行。
 */
export function commandLineLength(text: string): number {
  let extra = 0;
  for (const char of text) {
    if (char === '"' || char === "\\") {
      extra += 1;
    }
  }
  return text.length + extra;
}

export interface QueuedEnvelope {
  messageId: number;
  toSessionId: string;
  /** 已经套好「[名字 · 编号]」开头的全文 */
  envelope: string;
}

/** 收件会话这一刻的情况。 */
export interface DeliveryTarget {
  /** 正在跑：fleet 开的一轮还没完、工具报告它在忙，或者人正在工具里开着它 */
  busy: boolean;
  /** 工具能在会话干活中途接话 */
  midTurn: boolean;
  /** 送话要在本机拉起一个进程（受「同时最多跑几轮」限制） */
  localProcess: boolean;
}

export interface DeliveryPlanInput {
  /** 排队中的消息，按编号（也就是发送先后）升序 */
  queued: readonly QueuedEnvelope[];
  /** 收件会话的情况；不在这里的会话这一刻不送（例如工具没开） */
  targets: ReadonlyMap<string, DeliveryTarget>;
  /** 本机现在跑着几个会话进程 */
  runningLocalTurns: number;
  /** 本机同时最多跑几个会话进程；内存有限，叫醒太多会把机器拖垮 */
  maxRunningTurns: number;
  /** 合成一段时最多几个字，默认 TURN_PROMPT_MAX_CHARS */
  maxChars?: number;
}

export interface PlannedDelivery {
  sessionId: string;
  /** 这次送的消息，按发送先后 */
  messageIds: number[];
  /** 送进去的全文 */
  prompt: string;
}

/**
 * 中途能接话的会话：每条排着的消息各送一次。
 * 中途接不了话的会话：按「谁排得最早谁先」挑，会话的先后取它最早那条排队消息的编号；
 * 每个会话一次最多凑到 maxChars 个字；本机进程数到上限就不再开新的。
 */
export function planDeliveries(input: DeliveryPlanInput): PlannedDelivery[] {
  const maxChars = input.maxChars ?? TURN_PROMPT_MAX_CHARS;
  let slots = Math.max(0, input.maxRunningTurns - input.runningLocalTurns);

  // Map 保留插入顺序：queued 按编号升序，第一次见到某个会话的时刻就是它最早那条消息。
  const bySession = new Map<string, QueuedEnvelope[]>();
  for (const item of input.queued) {
    const list = bySession.get(item.toSessionId);
    if (list === undefined) {
      bySession.set(item.toSessionId, [item]);
    } else {
      list.push(item);
    }
  }

  const plans: PlannedDelivery[] = [];
  for (const [sessionId, items] of bySession) {
    const target = input.targets.get(sessionId);
    if (target === undefined) {
      continue;
    }
    if (target.midTurn) {
      for (const item of items) {
        plans.push({ sessionId, messageIds: [item.messageId], prompt: item.envelope });
      }
      continue;
    }
    if (target.busy) {
      continue;
    }
    if (target.localProcess && slots === 0) {
      continue;
    }
    const taken = takeWithinLimit(items, maxChars);
    plans.push({
      sessionId,
      messageIds: taken.map((item) => item.messageId),
      prompt: joinEnvelopes(taken.map((item) => item.envelope)),
    });
    if (target.localProcess) {
      slots -= 1;
    }
  }
  return plans;
}

/** 按顺序取，凑到 maxChars 为止；第一条无论多长都取，只在两条之间拆。 */
function takeWithinLimit(items: readonly QueuedEnvelope[], maxChars: number): QueuedEnvelope[] {
  const taken: QueuedEnvelope[] = [];
  let length = 0;
  for (const item of items) {
    const size = commandLineLength(item.envelope);
    const added = taken.length === 0 ? size : ENVELOPE_SEPARATOR.length + size;
    if (taken.length > 0 && length + added > maxChars) {
      break;
    }
    taken.push(item);
    length += added;
  }
  return taken;
}
