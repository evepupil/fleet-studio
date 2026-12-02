import { CopyButton } from "@/components/CopyButton";

/** 「接着聊」：在它自己的工具里接着聊的办法，原文照登，可复制。 */
export function OpenHint({ hint }: { hint: string }) {
  if (hint === "") {
    return null;
  }
  return (
    <div
      data-open-hint
      className="mt-4 flex min-w-0 items-start gap-3 rounded-md border border-line bg-raised px-3 py-2"
    >
      <span className="shrink-0 pt-0.5 text-12 text-fg-3">接着聊</span>
      <span className="min-w-0 flex-1 text-13 break-words text-fg-1 [overflow-wrap:anywhere]">
        {hint}
      </span>
      <span className="-my-0.5 shrink-0">
        <CopyButton text={hint} label="复制" />
      </span>
    </div>
  );
}
