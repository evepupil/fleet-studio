import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { parseSessionRole, parseWorkflow, type SessionRole, type Workflow } from "@fleet/core";

/**
 * 给长期会话用的角色文件和工作流文件（需求 W3）。两处来源，同名时用户的盖过仓库自带的：
 * - 数据目录下的 `session-roles/*.md`、`workflows/*.md`（用户自己增删改，不用动仓库）；
 * - 仓库自带的 `roles/sessions/*.md`、`roles/workflows/*.md`（设计、开发、门禁和一份标准流程）。
 * 文件都很小，每次用到时现读，改完立刻生效。
 */
export interface RoleStore {
  roles(): Promise<SessionRole[]>;
  role(name: string): Promise<SessionRole | null>;
  workflows(): Promise<Workflow[]>;
  workflow(name: string): Promise<Workflow | null>;
}

export function createRoleStore(home: string, builtinRoot: string): RoleStore {
  const roleDirs = [join(builtinRoot, "roles", "sessions"), join(home, "session-roles")];
  const workflowDirs = [join(builtinRoot, "roles", "workflows"), join(home, "workflows")];

  async function roles(): Promise<SessionRole[]> {
    const files = await readMarkdownFiles(roleDirs);
    return [...files].map(([name, text]) => parseSessionRole(name, text));
  }

  async function workflows(): Promise<Workflow[]> {
    const known = new Set((await roles()).map((role) => role.name));
    const files = await readMarkdownFiles(workflowDirs);
    return [...files].map(([name, text]) => parseWorkflow(name, text, known));
  }

  return {
    roles,
    async role(name: string): Promise<SessionRole | null> {
      return (await roles()).find((role) => role.name === name) ?? null;
    },
    workflows,
    async workflow(name: string): Promise<Workflow | null> {
      return (await workflows()).find((workflow) => workflow.name === name) ?? null;
    },
  };
}

/** 按目录先后读 *.md，后面目录里同名的盖过前面的；目录不存在就跳过。按名字排序返回。 */
async function readMarkdownFiles(dirs: readonly string[]): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const dir of dirs) {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    for (const fileName of names) {
      if (extname(fileName).toLowerCase() !== ".md") {
        continue;
      }
      try {
        files.set(
          basename(fileName, extname(fileName)),
          await readFile(join(dir, fileName), "utf8"),
        );
      } catch {
        // 读不了的文件跳过
      }
    }
  }
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b, "zh-CN")));
}
