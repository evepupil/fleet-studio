import type { Usage } from "../../domain/usage.js";

/** 一轮一个进程的 agent，进程退出后从输出里读出来的这一轮结果。 */
export interface CliTurnResult {
  /** 输出里报出来的会话编号；没有为 null */
  sessionRef: string | null;
  /** 这一轮最后一段话 */
  finalText: string | null;
  /** 工具自己报告这一轮正常收尾 */
  ok: boolean;
  usage: Usage;
  /** 出错时给人看的原因；正常时为 null */
  errorMessage: string | null;
}
