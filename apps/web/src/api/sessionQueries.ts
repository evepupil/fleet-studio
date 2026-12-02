import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { SessionMessagesQuery } from "@/api/dataSource";
import { createThrottledInvalidation, useDataSource } from "@/api/queries";

/** 消息一页多少条（往前翻一次加载这么多） */
export const MESSAGE_PAGE_SIZE = 50;
/** 工具里的记录最多多久重读一次 */
const TRANSCRIPT_REFRESH_MS = 3000;
const FIRST_PAGE: number | undefined = undefined;

export function useSessions() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: ["sessions"],
    queryFn: () => dataSource.getSessions(),
    staleTime: 30_000,
  });
}

export function useSessionDetail(id: string) {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: ["session", id],
    queryFn: () => dataSource.getSession(id),
  });
}

/** 消息分页：每页新的在前，下一页从这一页最小的编号往前取；不满一页说明到头了。 */
export function useSessionMessages(
  query: Omit<SessionMessagesQuery, "before" | "limit">,
  enabled = true,
) {
  const dataSource = useDataSource();
  return useInfiniteQuery({
    queryKey: ["messages", query],
    queryFn: ({ pageParam }) =>
      dataSource.getMessages({
        ...query,
        limit: MESSAGE_PAGE_SIZE,
        ...(pageParam === undefined ? {} : { before: pageParam }),
      }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => (page.length < MESSAGE_PAGE_SIZE ? undefined : page.at(-1)?.id),
    enabled,
  });
}

export function useTranscript(id: string, enabled: boolean) {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: ["transcript", id],
    queryFn: () => dataSource.getTranscript(id),
    enabled,
    staleTime: 0,
  });
}

/**
 * 收服务的会话推送：名册、详情、消息立刻重新拉（服务已经 300 毫秒节流过），
 * 工具里的记录要读文件，最多 3 秒一次。挂在外壳上，整站一份。
 */
export function useSessionsLive(): void {
  const dataSource = useDataSource();
  const client = useQueryClient();

  useEffect(() => {
    const transcript = createThrottledInvalidation(client, ["transcript"], TRANSCRIPT_REFRESH_MS);
    const unsubscribe = dataSource.subscribeSessions(() => {
      void client.invalidateQueries({ queryKey: ["sessions"] });
      void client.invalidateQueries({ queryKey: ["session"] });
      void client.invalidateQueries({ queryKey: ["messages"] });
      transcript.schedule();
    });
    return () => {
      unsubscribe();
      transcript.cancel();
    };
  }, [dataSource, client]);
}
