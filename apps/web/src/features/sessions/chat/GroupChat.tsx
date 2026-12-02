import { useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { SessionMessagesQuery } from "@/api/dataSource";
import { useSessions } from "@/api/sessionQueries";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SESSIONS_PATH } from "../common/paths";
import { MessageStream } from "../messages/MessageStream";
import { membersOf } from "../roster/rosterGroups";
import { MemberList } from "./MemberList";
import { PairFilter } from "./PairFilter";

interface GroupChatProps {
  projectKey: string;
  groupName: string;
}

/**
 * 群聊主体：「只看」筛选栏 + 左消息流 + 右成员栏（≥ 1024）。
 * 只看的选择写在地址的 ?a=&b= 里；不是这个组成员的编号当作没选。
 */
export function GroupChat({ projectKey, groupName }: GroupChatProps) {
  const navigate = useNavigate();
  const sessions = useSessions();
  const [params, setParams] = useSearchParams();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const scrollRef = useRef<HTMLDivElement>(null);
  const members = useMemo(
    () => membersOf(sessions.data ?? [], projectKey, groupName),
    [sessions.data, projectKey, groupName],
  );
  const memberIds = new Set(members.map((member) => member.id));
  const pick = (key: "a" | "b"): string | undefined => {
    const value = params.get(key);
    return value !== null && memberIds.has(value) ? value : undefined;
  };
  const a = pick("a");
  const b = pick("b");

  if (sessions.isPending) {
    return (
      <div className="mx-auto w-full max-w-[800px] px-6 pt-6 max-lg:px-4">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-2/3" />
      </div>
    );
  }
  if (sessions.isError) {
    return <ErrorState message={sessions.error.message} onRetry={() => void sessions.refetch()} />;
  }
  const first = members[0];
  if (first === undefined) {
    return (
      <div data-chat-missing className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          message="没有这个组"
          action={{ label: "回到会话", onClick: () => navigate(SESSIONS_PATH) }}
        />
      </div>
    );
  }

  const one = a ?? b;
  const other = a !== undefined ? b : undefined;
  const query: Omit<SessionMessagesQuery, "before" | "limit"> =
    one === undefined
      ? { project: first.projectPath, group: groupName }
      : other === undefined || other === one
        ? { session: one }
        : { session: one, with: other };
  const filtered = one !== undefined;
  const setPair = (next: { a: string | undefined; b: string | undefined }): void => {
    const nextParams = new URLSearchParams();
    if (next.a !== undefined) nextParams.set("a", next.a);
    if (next.b !== undefined) nextParams.set("b", next.b);
    setParams(nextParams, { replace: true });
  };

  return (
    <>
      <PairFilter members={members} a={a} b={b} onChange={setPair} />
      <div className="flex min-h-0 min-w-0 flex-1">
        <div
          id="chat-scroll"
          data-chat-scroll
          ref={scrollRef}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto flex w-full max-w-[800px] flex-col px-6 pb-8 max-lg:px-4">
            <MessageStream
              key={JSON.stringify(query)}
              query={query}
              scrollRef={scrollRef}
              initialScroll="bottom"
              emptyMessage={filtered ? "没有符合条件的消息" : "还没有消息"}
              {...(filtered
                ? {
                    emptyAction: {
                      label: "清除",
                      onClick: () => setPair({ a: undefined, b: undefined }),
                    },
                  }
                : {})}
            />
          </div>
        </div>
        {isDesktop ? (
          <aside className="w-[var(--detail-aside-w)] shrink-0 overflow-y-auto border-l border-line px-4 py-5">
            <MemberList members={members} />
          </aside>
        ) : null}
      </div>
    </>
  );
}
