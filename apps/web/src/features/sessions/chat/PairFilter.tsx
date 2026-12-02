import type { SessionView } from "@fleet/core";
import { Button } from "@/components/ui/button";
import { MemberPicker } from "./MemberPicker";

interface PairFilterProps {
  members: readonly SessionView[];
  a: string | undefined;
  b: string | undefined;
  onChange(next: { a: string | undefined; b: string | undefined }): void;
}

/** 「只看」筛选栏：选一个看和它有关的，选两个只看这两条之间的；窄屏整条横向滚动。 */
export function PairFilter({ members, a, b, onChange }: PairFilterProps) {
  return (
    <div
      data-pair-filter
      className="flex h-[var(--filter-bar-h)] shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-4 max-md:px-3"
    >
      <span className="shrink-0 text-12 text-fg-3">只看</span>
      <MemberPicker
        side="a"
        members={members}
        value={a}
        onChange={(next) => onChange({ a: next, b })}
      />
      <span aria-hidden="true" className="shrink-0 text-12 text-fg-3">
        ↔
      </span>
      <MemberPicker
        side="b"
        members={members}
        value={b}
        onChange={(next) => onChange({ a, b: next })}
      />
      {a !== undefined || b !== undefined ? (
        <Button
          type="button"
          variant="ghost"
          data-pair-clear
          className="shrink-0"
          onClick={() => onChange({ a: undefined, b: undefined })}
        >
          清除
        </Button>
      ) : null}
    </div>
  );
}
