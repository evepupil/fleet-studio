import type { SessionView, TranscriptEntry } from "@fleet/core";
import { useTranscript } from "@/api/sessionQueries";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { formatClock } from "@/lib/format";
import { useNow } from "@/state/nowStore";
import { FoldableText } from "../common/FoldableText";
import { WHO_LABEL } from "../common/sessionText";

const TEXT_CLASS: Readonly<Record<TranscriptEntry["who"], string>> = {
  user: "text-13 text-fg-1",
  assistant: "text-13 text-fg-1",
  tool: "font-mono text-12 text-fg-2",
  system: "text-13 text-fg-2",
};

const SKELETON_KEYS = ["t1", "t2", "t3", "t4"];

/** 它在工具里的完整记录（服务按需现读工具自己的记录文件）：谁说的、什么时候、一段文字。 */
export function TranscriptList({ session }: { session: SessionView }) {
  const now = useNow();
  const ready = session.agentRef !== null;
  const result = useTranscript(session.id, ready);

  if (!ready) {
    return <EmptyState message="会话还没建好" />;
  }
  if (result.isPending) {
    return (
      <div className="flex flex-col gap-4 pt-3">
        {SKELETON_KEYS.map((key) => (
          <Skeleton key={key} className="h-4 w-full" />
        ))}
      </div>
    );
  }
  if (result.isError) {
    return <ErrorState message={result.error.message} onRetry={() => void result.refetch()} />;
  }
  const transcript = result.data;
  if (!transcript.found || transcript.entries.length === 0) {
    return <EmptyState message="没找到它在工具里的记录" />;
  }

  return (
    <>
      {transcript.truncated ? (
        <p className="m-0 pt-3 text-12 text-fg-3">只显示最近 300 段</p>
      ) : null}
      <ol data-transcript className="m-0 flex list-none flex-col p-0">
        {transcript.entries.map((entry, index) => (
          <li
            // 记录只追加，下标在一次读取里稳定
            // biome-ignore lint/suspicious/noArrayIndexKey: 段没有自己的编号
            key={index}
            data-entry
            data-who={entry.who}
            className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-2 pt-3"
          >
            <span className="pt-px text-12 text-fg-3">{WHO_LABEL[entry.who]}</span>
            <div className="min-w-0">
              {entry.at !== null ? (
                <time dateTime={entry.at} className="block font-mono text-12 text-fg-3">
                  {formatClock(entry.at, now)}
                </time>
              ) : null}
              <FoldableText text={entry.text} className={TEXT_CLASS[entry.who]} />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
