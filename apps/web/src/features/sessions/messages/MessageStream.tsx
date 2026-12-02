import { ArrowDown } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SessionMessagesQuery } from "@/api/dataSource";
import { useSessionMessages } from "@/api/sessionQueries";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/state/nowStore";
import { DayDivider } from "./DayDivider";
import { MessageItem } from "./MessageItem";
import { buildMessageRows, mergeMessagePages } from "./messageRows";

/** 离底部多近算「在底部」 */
const BOTTOM_SLACK_PX = 80;
const SKELETON_KEYS = ["k1", "k2", "k3", "k4"];

interface MessageStreamProps {
  query: Omit<SessionMessagesQuery, "before" | "limit">;
  /** 外面那个滚动容器：跟随新消息、往前翻时保持位置都靠它 */
  scrollRef: RefObject<HTMLElement | null>;
  /** 第一次加载完要不要滚到最底（群聊要，详情页不要，免得把标题和属性滚走） */
  initialScroll: "bottom" | "none";
  emptyMessage: string;
  emptyAction?: { label: string; onClick(): void };
}

/**
 * 消息流：从旧到新，跨天插日期分隔，同一对 5 分钟内的连续消息合并头部；
 * 最上面「更早的消息」往前翻（保持当前阅读位置）；在底部时跟着新消息走，不在底部时出「有新消息」。
 */
export function MessageStream({
  query,
  scrollRef,
  initialScroll,
  emptyMessage,
  emptyAction,
}: MessageStreamProps) {
  const now = useNow();
  const result = useSessionMessages(query);
  const messages = useMemo(() => mergeMessagePages(result.data?.pages ?? []), [result.data]);
  const rows = useMemo(() => buildMessageRows(messages, now), [messages, now]);
  const [unseen, setUnseen] = useState(0);
  const newestRef = useRef<number | null>(null);
  const oldestRef = useRef<number | null>(null);
  const atBottomRef = useRef(true);
  /** 往前翻之前离底部的距离，内容插到上面后据此还原位置 */
  const anchorRef = useRef<number | null>(null);

  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const onScroll = (): void => {
      atBottomRef.current = isAtBottom(element);
      if (atBottomRef.current) {
        setUnseen(0);
      }
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [scrollRef]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    const newest = messages.at(-1)?.id ?? null;
    const oldest = messages[0]?.id ?? null;
    const previousNewest = newestRef.current;
    const previousOldest = oldestRef.current;
    newestRef.current = newest;
    oldestRef.current = oldest;
    if (element === null || newest === null) {
      return;
    }
    if (previousNewest === null) {
      if (initialScroll === "bottom") {
        element.scrollTop = element.scrollHeight;
      }
      atBottomRef.current = isAtBottom(element);
      return;
    }
    // 只在更早的那页真到了时还原位置；中途来的别的刷新（例如推送带来的新消息）不动它
    if (
      anchorRef.current !== null &&
      oldest !== null &&
      previousOldest !== null &&
      oldest < previousOldest
    ) {
      element.scrollTop = element.scrollHeight - anchorRef.current;
      anchorRef.current = null;
    }
    if (newest > previousNewest) {
      if (atBottomRef.current) {
        element.scrollTop = element.scrollHeight;
      } else {
        const added = messages.filter((message) => message.id > previousNewest).length;
        setUnseen((count) => count + added);
      }
    }
  }, [messages, scrollRef, initialScroll]);

  function loadOlder(): void {
    const element = scrollRef.current;
    if (element !== null) {
      anchorRef.current = element.scrollHeight - element.scrollTop;
    }
    void result.fetchNextPage().then((next) => {
      if (next.isError) {
        anchorRef.current = null;
      }
    });
  }

  function jumpToLatest(): void {
    const element = scrollRef.current;
    if (element !== null) {
      element.scrollTop = element.scrollHeight;
    }
    setUnseen(0);
  }

  if (result.isPending) {
    return (
      <div data-messages-loading className="flex flex-col gap-5 pt-3">
        {SKELETON_KEYS.map((key) => (
          <div key={key} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  // 已经有数据时刷新失败不换掉整串消息，下次推送或点「更早的消息」会再试
  if (result.isError && result.data === undefined) {
    return <ErrorState message={result.error.message} onRetry={() => void result.refetch()} />;
  }

  if (messages.length === 0) {
    return <EmptyState message={emptyMessage} {...(emptyAction ? { action: emptyAction } : {})} />;
  }

  return (
    <>
      {result.hasNextPage ? (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            data-load-older
            disabled={result.isFetchingNextPage}
            onClick={loadOlder}
            className="rounded-sm text-12 text-fg-2 transition-colors hover:text-fg-1 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {result.isFetchingNextPage
              ? "加载中"
              : result.isFetchNextPageError
                ? "加载失败，重试"
                : "更早的消息"}
          </button>
        </div>
      ) : null}
      <ol role="log" aria-label="消息" className="m-0 list-none p-0">
        {rows.map((row) =>
          row.kind === "day" ? (
            <DayDivider key={row.key} label={row.label} />
          ) : (
            <MessageItem key={row.key} message={row.message} compact={row.compact} now={now} />
          ),
        )}
      </ol>
      {unseen > 0 ? (
        <div className="pointer-events-none sticky bottom-4 flex justify-end">
          <button
            type="button"
            data-jump-latest
            onClick={jumpToLatest}
            className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-md border border-line bg-card px-2.5 text-12 font-medium text-fg-1 shadow-overlay transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ArrowDown aria-hidden="true" className="size-3" />
            有新消息
          </button>
        </div>
      ) : null}
    </>
  );
}

function isAtBottom(element: HTMLElement): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight < BOTTOM_SLACK_PX;
}
