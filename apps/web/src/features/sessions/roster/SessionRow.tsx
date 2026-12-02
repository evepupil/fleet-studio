import type { SessionView } from "@fleet/core";
import { Link } from "react-router";
import { formatClock } from "@/lib/format";
import { sessionPath } from "../common/paths";
import { SessionStateIcon } from "../common/SessionStateIcon";
import { plainPreview } from "../common/sessionText";

/** 名册的列：忙闲 / 名字 / 编号 / 角色 / agent / 排队 / 最近一轮 / 时间；窄屏依次去掉。 */
export const ROSTER_GRID =
  "grid items-center gap-x-3 grid-cols-[16px_minmax(0,1.2fr)_minmax(0,0.6fr)_88px] md:grid-cols-[16px_minmax(0,1.2fr)_56px_minmax(0,0.6fr)_minmax(0,0.7fr)_48px_88px] lg:grid-cols-[16px_minmax(0,1.2fr)_56px_minmax(0,0.6fr)_minmax(0,0.7fr)_48px_minmax(0,1.6fr)_88px]";

/** 最近一轮的一句话：回的第一行，失败写原因，进行中不写。 */
function turnSummary(session: SessionView): string {
  const turn = session.lastTurn;
  if (turn === null || turn.status === "running") {
    return "";
  }
  if (turn.status === "failed" || turn.status === "cancelled") {
    return turn.errorMessage ?? "";
  }
  return plainPreview(turn.finalText ?? "");
}

function activityAt(session: SessionView): string {
  const turn = session.lastTurn;
  return turn?.endedAt ?? turn?.startedAt ?? session.createdAt;
}

export function SessionRow({ session, now }: { session: SessionView; now: number }) {
  const summary = turnSummary(session);
  return (
    <Link
      to={sessionPath(session.id)}
      data-session-row={session.id}
      className={`${ROSTER_GRID} h-9 border-b border-line px-3 text-13 transition-colors duration-[var(--dur-fast)] last:border-b-0 hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand`}
    >
      <SessionStateIcon state={session.state} />
      <span className="min-w-0 truncate text-fg-1" title={session.name}>
        {session.name}
      </span>
      <span className="font-mono text-12 text-fg-3 max-md:hidden">{session.id}</span>
      <span className="min-w-0 truncate text-fg-2" title={session.role}>
        {session.role || "—"}
      </span>
      <span className="min-w-0 truncate text-fg-2 max-md:hidden" title={session.agentLabel}>
        {session.agentLabel}
      </span>
      <span className="font-mono text-12 text-fg-2 max-md:hidden">
        {session.queuedCount > 0 ? `排 ${session.queuedCount}` : ""}
      </span>
      <span className="min-w-0 truncate text-12 text-fg-3 max-lg:hidden" title={summary}>
        {summary}
      </span>
      <span className="text-right font-mono text-12 whitespace-nowrap text-fg-3">
        {formatClock(activityAt(session), now)}
      </span>
    </Link>
  );
}
