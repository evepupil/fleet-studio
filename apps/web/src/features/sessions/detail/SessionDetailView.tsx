import { useRef } from "react";
import { useSearchParams } from "react-router";
import { useSessionDetail } from "@/api/sessionQueries";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Label } from "@/components/Label";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SessionStateIcon } from "../common/SessionStateIcon";
import { STATE_LABEL } from "../common/sessionText";
import { MessageStream } from "../messages/MessageStream";
import { OpenHint } from "./OpenHint";
import { SessionProperties } from "./SessionProperties";
import { TranscriptList } from "./TranscriptList";

type Tab = "messages" | "transcript";

const TAB_OPTIONS: readonly { value: Tab; label: string }[] = [
  { value: "messages", label: "消息" },
  { value: "transcript", label: "工具里的记录" },
];

const PROPERTY_SKELETON_KEYS = ["p1", "p2", "p3", "p4", "p5", "p6"];

interface SessionDetailViewProps {
  id: string;
  onBack(): void;
}

/** 会话详情：左边标题、接着聊、消息 / 工具里的记录两个页签；右边属性栏（窄屏挪到标题下面）。 */
export function SessionDetailView({ id, onBack }: SessionDetailViewProps) {
  const result = useSessionDetail(id);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "transcript" ? "transcript" : "messages";

  if (result.isPending) {
    return (
      <div data-detail className="flex min-h-0 min-w-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[800px] px-6 pt-6 max-lg:px-4">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="mt-3 h-4 w-24" />
            <Skeleton className="mt-4 h-9 w-full" />
            <Skeleton className="mt-6 h-7 w-44" />
          </div>
        </div>
        {isDesktop ? (
          <aside className="flex w-[var(--detail-aside-w)] shrink-0 flex-col gap-4 border-l border-line px-4 py-5">
            {PROPERTY_SKELETON_KEYS.map((key) => (
              <Skeleton key={key} className="h-4 w-full" />
            ))}
          </aside>
        ) : null}
      </div>
    );
  }
  if (result.isError) {
    return (
      <div data-detail className="flex flex-1 items-center justify-center p-6">
        <ErrorState message={result.error.message} onRetry={() => void result.refetch()} />
      </div>
    );
  }
  const detail = result.data;
  if (detail === null) {
    return (
      <div data-detail className="flex flex-1 items-center justify-center p-6">
        <EmptyState message="名册里没有这条会话" action={{ label: "回到会话", onClick: onBack }} />
      </div>
    );
  }
  const { session } = detail;

  return (
    <div data-detail className="flex min-h-0 min-w-0 flex-1">
      <div id="session-scroll" ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[800px] flex-col px-6 pt-6 pb-12 max-lg:px-4 max-lg:pt-4">
          <header data-session-header className="min-w-0">
            <h2 className="m-0 text-16 font-medium break-words text-fg-1 [overflow-wrap:anywhere]">
              {session.name}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-13 text-fg-2">
              <SessionStateIcon state={session.state} />
              {STATE_LABEL[session.state]}
              {session.removedAt !== null ? <Label>已移出</Label> : null}
            </div>
            {session.description !== "" ? (
              <p className="m-0 mt-2 text-13 break-words text-fg-2">{session.description}</p>
            ) : null}
          </header>
          <OpenHint hint={detail.openHint} />
          {!isDesktop ? <SessionProperties session={session} variant="inline" /> : null}
          <div data-session-tab className="mt-6">
            <SegmentedControl
              options={TAB_OPTIONS}
              value={tab}
              onChange={(next) => {
                const nextParams = new URLSearchParams(params);
                if (next === "transcript") nextParams.set("tab", "transcript");
                else nextParams.delete("tab");
                setParams(nextParams, { replace: true });
              }}
              ariaLabel="内容"
              name="session-tab"
            />
          </div>
          {tab === "messages" ? (
            <MessageStream
              query={{ session: session.id }}
              scrollRef={scrollRef}
              initialScroll="none"
              emptyMessage="还没有消息"
            />
          ) : (
            <TranscriptList session={session} />
          )}
        </div>
      </div>
      {isDesktop ? (
        <aside
          data-properties-aside
          className="w-[var(--detail-aside-w)] shrink-0 overflow-y-auto border-l border-line px-4 py-5"
        >
          <SessionProperties session={session} variant="aside" />
        </aside>
      ) : null}
    </div>
  );
}
