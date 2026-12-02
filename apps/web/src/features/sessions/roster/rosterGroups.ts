import type { SessionView } from "@fleet/core";

export interface RosterGroup {
  /** 没有组为空串（显示成「未分组」，排在最后） */
  name: string;
  workflow: string;
  sessions: SessionView[];
}

export interface RosterProject {
  projectKey: string;
  projectName: string;
  projectPath: string;
  count: number;
  groups: RosterGroup[];
}

/** 一个有名字的组：切组菜单和群聊页用。 */
export interface GroupRef {
  projectKey: string;
  projectName: string;
  projectPath: string;
  groupName: string;
}

const byName = (a: string, b: string): number => a.localeCompare(b, "zh-Hans-CN");

/**
 * 名册按项目分段、段内按组分块：项目和组都按名字排，没有组的收进最后一块；
 * 组内保持接口给的顺序（建会话的先后）。已移出名册的不列。
 */
export function groupRoster(sessions: readonly SessionView[]): RosterProject[] {
  const projects = new Map<string, RosterProject>();
  for (const session of sessions) {
    if (session.removedAt !== null) {
      continue;
    }
    let project = projects.get(session.projectKey);
    if (project === undefined) {
      project = {
        projectKey: session.projectKey,
        projectName: session.projectName,
        projectPath: session.projectPath,
        count: 0,
        groups: [],
      };
      projects.set(session.projectKey, project);
    }
    project.count += 1;
    let group = project.groups.find((item) => item.name === session.groupName);
    if (group === undefined) {
      group = { name: session.groupName, workflow: session.workflow, sessions: [] };
      project.groups.push(group);
    }
    group.sessions.push(session);
  }
  const sorted = [...projects.values()].sort((a, b) => byName(a.projectName, b.projectName));
  for (const project of sorted) {
    project.groups.sort((a, b) => {
      if (a.name === "" || b.name === "") {
        return a.name === "" ? (b.name === "" ? 0 : 1) : -1;
      }
      return byName(a.name, b.name);
    });
  }
  return sorted;
}

/** 名册里全部有名字的组，按项目名、组名排。 */
export function listGroups(sessions: readonly SessionView[]): GroupRef[] {
  const groups: GroupRef[] = [];
  for (const project of groupRoster(sessions)) {
    for (const group of project.groups) {
      if (group.name !== "") {
        groups.push({
          projectKey: project.projectKey,
          projectName: project.projectName,
          projectPath: project.projectPath,
          groupName: group.name,
        });
      }
    }
  }
  return groups;
}

/** 一个组的成员（在名册里的）。 */
export function membersOf(
  sessions: readonly SessionView[],
  projectKey: string,
  groupName: string,
): SessionView[] {
  return sessions.filter(
    (session) =>
      session.removedAt === null &&
      session.projectKey === projectKey &&
      session.groupName === groupName,
  );
}
