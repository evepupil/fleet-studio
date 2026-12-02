/**
 * 读 `claude agents --json` 的输出：一个数组，列出正开着的会话（人交互式打开的 interactive，
 * 和后台跑的 background），每项带 sessionId。fleet 给 Claude Code 会话送话前查一下：
 * 人正开着这条会话时先排着，免得同一条会话上同时跑两个进程、交互那边看不到。
 * 读不懂就当作没人开着（返回空集合），不挡送话。
 */
export function parseClaudeAgentsJson(stdout: string): Set<string> {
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
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const shape: { sessionId?: unknown } = item;
    if (typeof shape.sessionId === "string" && shape.sessionId.length > 0) {
      open.add(shape.sessionId);
    }
  }
  return open;
}
