import type { SessionView } from "@fleet/core";
import { Link } from "react-router";
import { sessionPath } from "../common/paths";
import { SessionStateIcon } from "../common/SessionStateIcon";

/** 群聊右栏：组里的成员，点了进会话详情。 */
export function MemberList({ members }: { members: readonly SessionView[] }) {
  return (
    <nav aria-label="成员" data-chat-members>
      <div className="mb-2 text-12 text-fg-3">成员</div>
      <div className="flex flex-col gap-px">
        {members.map((member) => (
          <Link
            key={member.id}
            to={sessionPath(member.id)}
            data-chat-member={member.id}
            className="flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-13 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          >
            <SessionStateIcon state={member.state} />
            <span className="min-w-0 truncate text-fg-1" title={member.name}>
              {member.name}
            </span>
            <span className="ml-auto shrink-0 text-12 text-fg-3">{member.role}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
