/** 长文字折叠的阈值：超过 8 行或 600 字（和任务时间线的 8 行一致，字数兜住不换行的长串）。 */
export const FOLD_MAX_LINES = 8;
export const FOLD_MAX_CHARS = 600;

export function shouldFold(text: string): boolean {
  return text.length > FOLD_MAX_CHARS || text.split("\n").length > FOLD_MAX_LINES;
}
