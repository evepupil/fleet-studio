import type { SessionView } from "@fleet/core";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SessionStateIcon } from "../common/SessionStateIcon";

const NONE = "__none__";

interface MemberPickerProps {
  /** "a" 或 "b"：交互检查用 data-pair-a / data-pair-b 找到它 */
  side: "a" | "b";
  members: readonly SessionView[];
  value: string | undefined;
  onChange(value: string | undefined): void;
}

/** 「只看」里的一个成员下拉：未选写「成员」，第一项「不限」清掉这一边。 */
export function MemberPicker({ side, members, value, onChange }: MemberPickerProps) {
  const selected = members.find((member) => member.id === value);
  const sideAttr = side === "a" ? { "data-pair-a": "" } : { "data-pair-b": "" };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="max-w-[180px] shrink-0" {...sideAttr}>
          <span className={`min-w-0 truncate ${selected ? "" : "text-fg-3"}`}>
            {selected?.name ?? "成员"}
          </span>
          <ChevronDown aria-hidden="true" className="size-3 text-fg-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[320px] overflow-y-auto">
        <DropdownMenuRadioGroup
          value={value ?? NONE}
          onValueChange={(next) => onChange(next === NONE ? undefined : next)}
        >
          <DropdownMenuRadioItem value={NONE} data-pair-option="none">
            不限
          </DropdownMenuRadioItem>
          {members.map((member) => (
            <DropdownMenuRadioItem key={member.id} value={member.id} data-pair-option={member.id}>
              <SessionStateIcon state={member.state} size={12} />
              <span className="max-w-[220px] truncate" title={member.name}>
                {member.name}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
