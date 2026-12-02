import { useMemo } from "react";
import { useSessions } from "@/api/sessionQueries";
import { ColorDot } from "@/components/ColorDot";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { projectColorVar } from "@/lib/colors";
import { useNow } from "@/state/nowStore";
import { useProjectLookup } from "@/state/useProjectLookup";
import { RosterGroupBlock } from "./RosterGroupBlock";
import { groupRoster } from "./rosterGroups";

const SKELETON_GROUPS = ["g1", "g2"];
const SKELETON_ROWS = ["r1", "r2", "r3"];

/** 名册：按项目分段、段内按组分块。 */
export function Roster() {
  const now = useNow();
  const lookupProject = useProjectLookup();
  const result = useSessions();
  const projects = useMemo(() => groupRoster(result.data ?? []), [result.data]);

  if (result.isPending) {
    return (
      <div data-roster-loading>
        {SKELETON_GROUPS.map((group) => (
          <div key={group} className="mt-2 rounded-lg border border-line bg-card p-3 shadow-card">
            <Skeleton className="mb-3 h-4 w-32" />
            {SKELETON_ROWS.map((row) => (
              <Skeleton key={row} className="mt-2 h-5 w-full" />
            ))}
          </div>
        ))}
      </div>
    );
  }
  if (result.isError) {
    return <ErrorState message={result.error.message} onRetry={() => void result.refetch()} />;
  }
  if (projects.length === 0) {
    return <EmptyState message="名册里还没有会话" command="fleet group new <组名>" />;
  }

  return (
    <div data-roster className="flex flex-col gap-6">
      {projects.map((project) => {
        const colorIndex = lookupProject(project.projectKey).colorIndex;
        return (
          <section
            key={project.projectKey}
            data-roster-project={project.projectKey}
            aria-label={project.projectName}
          >
            <div className="flex h-8 min-w-0 items-center gap-2">
              <ColorDot
                colorVar={colorIndex === undefined ? "var(--text-3)" : projectColorVar(colorIndex)}
                size={8}
              />
              <span
                className="min-w-0 truncate text-13 font-medium text-fg-1"
                title={project.projectPath}
              >
                {project.projectName}
              </span>
              <span className="shrink-0 font-mono text-12 text-fg-3">{project.count}</span>
            </div>
            {project.groups.map((group) => (
              <RosterGroupBlock
                key={group.name}
                projectKey={project.projectKey}
                group={group}
                now={now}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}
