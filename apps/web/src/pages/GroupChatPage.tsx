import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";
import { useSessions } from "@/api/sessionQueries";
import { ViewBar } from "@/components/ViewBar";
import { GroupChat } from "@/features/sessions/chat/GroupChat";
import { GroupSwitch } from "@/features/sessions/chat/GroupSwitch";
import { SESSIONS_PATH } from "@/features/sessions/common/paths";
import { listGroups } from "@/features/sessions/roster/rosterGroups";
import { useProjectLookup } from "@/state/useProjectLookup";

/** 会话 · 群聊（第四版）：一个组的消息按时间排成群聊。 */
export function GroupChatPage() {
  const { projectKey = "", groupName = "" } = useParams();
  const navigate = useNavigate();
  const sessions = useSessions();
  const lookupProject = useProjectLookup();
  const groups = useMemo(() => listGroups(sessions.data ?? []), [sessions.data]);
  const projectName =
    groups.find((group) => group.projectKey === projectKey)?.projectName ??
    lookupProject(projectKey).name;

  return (
    <>
      <ViewBar
        documentTitle={`${groupName} · 群聊`}
        title={
          <>
            <button
              type="button"
              data-chat-back
              onClick={() => navigate(SESSIONS_PATH)}
              className="shrink-0 rounded-sm text-fg-2 transition-colors hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              会话
            </button>
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-fg-3" />
            <span className="min-w-0 truncate text-fg-2 max-md:hidden" title={projectName}>
              {projectName}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-fg-3 max-md:hidden"
            />
            <GroupSwitch groups={groups} projectKey={projectKey} groupName={groupName} />
          </>
        }
      />
      <div data-page-body className="flex min-h-0 flex-1 flex-col">
        <GroupChat projectKey={projectKey} groupName={groupName} />
      </div>
    </>
  );
}
