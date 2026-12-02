import type { SessionState } from "@fleet/core";
import { STATE_LABEL } from "./sessionText";

interface SessionStateIconProps {
  state: SessionState;
  size?: 12 | 14 | 16;
  /** 给了就作为无障碍名称，否则用状态词 */
  label?: string;
  className?: string;
}

const COLOR_CLASS: Readonly<Record<SessionState, string>> = {
  idle: "text-fg-3",
  busy: "text-status-running",
  unknown: "text-status-queued",
};

/** 会话忙闲：空闲实线空心圈、在忙同任务「工作中」、查不到同「排队中」的虚线圈。 */
export function SessionStateIcon({ state, size = 14, label, className }: SessionStateIconProps) {
  const name = label ?? STATE_LABEL[state];
  return (
    <svg
      role="img"
      aria-label={name}
      data-session-state={state}
      className={`shrink-0 ${COLOR_CLASS[state]} ${className ?? ""}`}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
    >
      <title>{name}</title>
      {state === "unknown" ? (
        <circle
          cx="8"
          cy="8"
          r="6"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeDasharray="2.4 2.3"
        />
      ) : (
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.7" />
      )}
      {state === "busy" ? <path d="M8 4.5 A3.5 3.5 0 0 1 8 11.5 Z" fill="currentColor" /> : null}
    </svg>
  );
}
