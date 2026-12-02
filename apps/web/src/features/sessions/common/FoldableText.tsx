import { useState } from "react";
import { shouldFold } from "./fold";

interface FoldableTextProps {
  text: string;
  /** 正文的字号和颜色，例如 "text-13 text-fg-1" */
  className: string;
}

/** 原样显示一段文字（保留换行）；超过 8 行或 600 字先折叠，下面一个「展开全部 / 收起」。 */
export function FoldableText({ text, className }: FoldableTextProps) {
  const [expanded, setExpanded] = useState(false);
  const foldable = shouldFold(text);
  return (
    <>
      <p
        className={`m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className} ${foldable && !expanded ? "line-clamp-8" : ""}`}
      >
        {text}
      </p>
      {foldable ? (
        <button
          type="button"
          data-message-toggle
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 rounded-sm text-12 text-fg-2 transition-colors hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {expanded ? "收起" : "展开全部"}
        </button>
      ) : null}
    </>
  );
}
