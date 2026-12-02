import { ChevronRight } from "lucide-react";
import { useCallback } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useSessionDetail } from "@/api/sessionQueries";
import { CopyButton } from "@/components/CopyButton";
import { ViewBar } from "@/components/ViewBar";
import { groupChatPath, SESSIONS_PATH } from "@/features/sessions/common/paths";
import { SessionDetailView } from "@/features/sessions/detail/SessionDetailView";
import { useEscapeBack } from "@/hooks/useEscapeBack";

/** 会话 · 详情（第四版）。 */
export function SessionDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const detail = useSessionDetail(id);
  const session = detail.data?.session ?? null;

  // 站内跳进来的退回上一页（名册、群聊、别的会话）；直接打开链接的回名册
  const goBack = useCallback(() => {
    if (location.key !== "default") {
      navigate(-1);
    } else {
      navigate(SESSIONS_PATH);
    }
  }, [location.key, navigate]);

  useEscapeBack(goBack);

  return (
    <>
      <ViewBar
        documentTitle={session?.name ?? `会话 ${id}`}
        title={
          <>
            <button
              type="button"
              data-session-back
              onClick={goBack}
              className="shrink-0 rounded-sm text-fg-2 transition-colors hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              会话
            </button>
            {session !== null && session.groupName !== "" ? (
              <>
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-fg-3 max-md:hidden"
                />
                <Link
                  to={groupChatPath(session.projectKey, session.groupName)}
                  data-session-group-crumb
                  title={session.groupName}
                  className="min-w-0 truncate rounded-sm text-fg-2 transition-colors hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand max-md:hidden"
                >
                  {session.groupName}
                </Link>
              </>
            ) : null}
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-fg-3" />
            <span
              data-session-crumb
              className="min-w-0 truncate text-fg-1"
              title={session?.name ?? id}
            >
              {session?.name ?? id}
            </span>
          </>
        }
        right={
          <span data-copy-id>
            <CopyButton text={id} label="复制编号" />
          </span>
        }
      />
      <div data-page-body className="flex min-h-0 flex-1">
        <SessionDetailView id={id} onBack={goBack} />
      </div>
    </>
  );
}
