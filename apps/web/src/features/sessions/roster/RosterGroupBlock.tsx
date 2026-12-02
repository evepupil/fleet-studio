import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { Label } from "@/components/Label";
import { groupChatPath } from "../common/paths";
import type { RosterGroup } from "./rosterGroups";
import { SessionRow } from "./SessionRow";

interface RosterGroupBlockProps {
  projectKey: string;
  group: RosterGroup;
  now: number;
}

/** 一个组：白卡片，块头写组名、工作流、人数和「群聊」入口；没有组的叫「未分组」，没有入口。 */
export function RosterGroupBlock({ projectKey, group, now }: RosterGroupBlockProps) {
  const named = group.name !== "";
  const head = (
    <>
      <span className="min-w-0 truncate font-medium text-fg-1" title={group.name}>
        {named ? group.name : "未分组"}
      </span>
      {group.workflow !== "" ? <Label className="shrink-0">{group.workflow}</Label> : null}
      <span className="shrink-0 font-mono text-12 text-fg-3">{group.sessions.length}</span>
      {named ? (
        <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-12 text-fg-2">
          群聊
          <ChevronRight aria-hidden="true" className="size-3" />
        </span>
      ) : null}
    </>
  );
  const headClass = "flex h-9 min-w-0 items-center gap-2 border-b border-line px-3 text-13";
  return (
    <div
      data-roster-group={group.name}
      className="mt-2 overflow-hidden rounded-lg border border-line bg-card shadow-card"
    >
      {named ? (
        <Link
          to={groupChatPath(projectKey, group.name)}
          data-group-chat-link
          className={`${headClass} transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand`}
        >
          {head}
        </Link>
      ) : (
        <div className={headClass}>{head}</div>
      )}
      <div className="flex flex-col">
        {group.sessions.map((session) => (
          <SessionRow key={session.id} session={session} now={now} />
        ))}
      </div>
    </div>
  );
}
