import { ChevronDown } from "lucide-react";
import { useNavigate } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { groupChatPath } from "../common/paths";
import type { GroupRef } from "../roster/rosterGroups";

interface GroupSwitchProps {
  groups: readonly GroupRef[];
  projectKey: string;
  groupName: string;
}

/** 面包屑最后一段：当前组名，点开按「项目 › 组」列出全部组，选了换过去（「只看」随之清掉）。 */
export function GroupSwitch({ groups, projectKey, groupName }: GroupSwitchProps) {
  const navigate = useNavigate();
  const current = groups.findIndex(
    (group) => group.projectKey === projectKey && group.groupName === groupName,
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-group-switch
          className="inline-flex min-w-0 items-center gap-1 rounded-sm text-fg-1 transition-colors hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="min-w-0 truncate" title={groupName}>
            {groupName}
          </span>
          <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-fg-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[360px] overflow-y-auto">
        <DropdownMenuRadioGroup
          value={String(current)}
          onValueChange={(value) => {
            const target = groups[Number(value)];
            if (target !== undefined) {
              navigate(groupChatPath(target.projectKey, target.groupName));
            }
          }}
        >
          {groups.map((group, index) => (
            <DropdownMenuRadioItem
              key={`${group.projectKey}/${group.groupName}`}
              value={String(index)}
              data-group-option={group.groupName}
            >
              <span className="max-w-[140px] truncate text-fg-3" title={group.projectName}>
                {group.projectName}
              </span>
              <span aria-hidden="true" className="text-fg-3">
                ›
              </span>
              <span className="max-w-[160px] truncate" title={group.groupName}>
                {group.groupName}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
