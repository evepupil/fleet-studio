import type { MessageParty, MessageView } from "@fleet/core";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { formatClock } from "@/lib/format";
import { FoldableText } from "../common/FoldableText";
import { sessionPath } from "../common/paths";

interface MessageItemProps {
  message: MessageView;
  /** 和上一条同一对、5 分钟内：不画头部 */
  compact: boolean;
  now: number;
}

const NAME_CLASS =
  "max-w-[240px] truncate rounded-sm font-medium text-fg-1 hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

function PartyName({ party }: { party: MessageParty | null }) {
  if (party === null) {
    return <span className="font-medium text-fg-1">用户</span>;
  }
  return (
    <Link to={sessionPath(party.id)} title={party.name} className={NAME_CLASS} data-message-party>
      {party.name}
    </Link>
  );
}

/** 一条消息：谁 → 谁、时间、排队中 / 送达失败，下面是原话（长的折叠）。 */
export function MessageItem({ message, compact, now }: MessageItemProps) {
  return (
    <li
      data-message={message.id}
      data-message-status={message.status}
      className={compact ? "pt-1" : "pt-3"}
    >
      {compact ? null : (
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-13">
          <PartyName party={message.from} />
          <ArrowRight aria-label="发给" className="size-3 shrink-0 self-center text-fg-3" />
          <PartyName party={message.to} />
          <time
            dateTime={message.createdAt}
            title={new Date(message.createdAt).toLocaleString()}
            className="font-mono text-12 text-fg-3"
          >
            {formatClock(message.createdAt, now)}
          </time>
          {message.status === "queued" ? (
            <span className="inline-flex items-center gap-1 text-12 text-fg-3">
              <svg aria-hidden="true" viewBox="0 0 16 16" width={12} height={12} fill="none">
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeDasharray="2.4 2.3"
                />
              </svg>
              排队中
            </span>
          ) : null}
          {message.status === "failed" ? (
            <span className="text-12 text-status-failed">送达失败</span>
          ) : null}
        </div>
      )}
      <div className={compact ? "" : "mt-0.5"}>
        <FoldableText text={message.content} className="text-13 text-fg-1" />
      </div>
      {message.status === "failed" && message.error !== null ? (
        <p className="m-0 mt-1 text-12 break-words text-status-failed">{message.error}</p>
      ) : null}
    </li>
  );
}
