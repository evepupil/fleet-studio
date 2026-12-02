import type { SessionView } from "@fleet/core";
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { ColorDot } from "@/components/ColorDot";
import { MonoPath } from "@/components/MonoPath";
import { projectColorVar } from "@/lib/colors";
import { formatClock, formatTokens } from "@/lib/format";
import { useNow } from "@/state/nowStore";
import { useProjectLookup } from "@/state/useProjectLookup";
import { groupChatPath } from "../common/paths";
import { SessionStateIcon } from "../common/SessionStateIcon";
import { ORIGIN_LABEL, STATE_LABEL, TURN_STATUS_LABEL } from "../common/sessionText";

interface SessionPropertiesProps {
  session: SessionView;
  variant: "aside" | "inline";
}

interface PropertyEntry {
  key: string;
  label: string;
  value: ReactNode;
}

const SUB_CLASS = "truncate text-12 text-fg-3";

/** 会话属性：右栏（≥ 1024）或标题下面的卡片（窄屏），画法同任务详情的属性栏。 */
export function SessionProperties({ session, variant }: SessionPropertiesProps) {
  const now = useNow();
  const project = useProjectLookup()(session.projectKey);
  const turn = session.lastTurn;
  const properties: PropertyEntry[] = [
    {
      key: "state",
      label: "状态",
      value: (
        <span className="inline-flex items-center gap-1.5">
          <SessionStateIcon state={session.state} />
          {STATE_LABEL[session.state]}
          {session.queuedCount > 0 ? (
            <span className="text-fg-3">· 排队 {session.queuedCount}</span>
          ) : null}
        </span>
      ),
    },
    { key: "id", label: "编号", value: <span className="font-mono">{session.id}</span> },
    {
      key: "role",
      label: "角色",
      value: (
        <div className="truncate" title={session.role}>
          {session.role || "—"}
        </div>
      ),
    },
    {
      key: "group",
      label: "组",
      value:
        session.groupName === "" ? (
          "—"
        ) : (
          <div className="min-w-0">
            <Link
              to={groupChatPath(session.projectKey, session.groupName)}
              className="block truncate rounded-sm hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              title={session.groupName}
            >
              {session.groupName}
            </Link>
            {session.workflow !== "" ? <div className={SUB_CLASS}>{session.workflow}</div> : null}
          </div>
        ),
    },
    {
      key: "project",
      label: "项目",
      value: (
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1" title={session.projectName}>
            <ColorDot
              colorVar={
                project.colorIndex === undefined
                  ? "var(--text-3)"
                  : projectColorVar(project.colorIndex)
              }
              size={6}
            />
            <span className="min-w-0 truncate">{session.projectName}</span>
          </div>
          <div className={SUB_CLASS}>
            <MonoPath path={session.projectPath} max={32} />
          </div>
        </div>
      ),
    },
    {
      key: "agent",
      label: "agent",
      value: (
        <div className="min-w-0">
          <div className="truncate">{session.agentLabel}</div>
          <div className={`${SUB_CLASS} font-mono`} title={session.model ?? undefined}>
            {session.model ?? "默认模型"}
          </div>
        </div>
      ),
    },
    {
      key: "cwd",
      label: "目录",
      value: (
        <div className="truncate">
          <MonoPath path={session.cwd} max={32} />
        </div>
      ),
    },
    { key: "origin", label: "来源", value: ORIGIN_LABEL[session.origin] },
    {
      key: "created",
      label: "建于",
      value: <span className="font-mono">{formatClock(session.createdAt, now)}</span>,
    },
    {
      key: "lastTurn",
      label: "最近一轮",
      value:
        turn === null ? (
          "—"
        ) : (
          <div className="min-w-0">
            <div className="truncate">
              第 {turn.seq} 轮 · {TURN_STATUS_LABEL[turn.status]}
            </div>
            <div className={SUB_CLASS}>
              <span className="font-mono">{formatClock(turn.endedAt ?? turn.startedAt, now)}</span>
              {turn.usage.totalTokens > 0 ? ` · ${formatTokens(turn.usage.totalTokens)} token` : ""}
            </div>
          </div>
        ),
    },
  ];

  const className =
    variant === "aside"
      ? "grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-3.5"
      : "mt-4 grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-line bg-card p-4 shadow-card md:grid-cols-2";

  return (
    <dl data-properties className={className}>
      {properties.map((property) =>
        variant === "aside" ? (
          <Fragment key={property.key}>
            <dt className="pt-px text-12 text-fg-3">{property.label}</dt>
            <dd data-prop={property.key} className="min-w-0 text-13 text-fg-1">
              {property.value}
            </dd>
          </Fragment>
        ) : (
          <div key={property.key} className="grid min-w-0 grid-cols-[64px_minmax(0,1fr)] gap-x-3">
            <dt className="pt-px text-12 text-fg-3">{property.label}</dt>
            <dd data-prop={property.key} className="min-w-0 text-13 text-fg-1">
              {property.value}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
