/**
 * 反重力桌面端新建对话要说明归到哪个项目（环境变量 ANTIGRAVITY_PROJECT_ID，调研 5.1）。
 * 项目清单在 ~/.gemini/config/projects/*.json，每个项目的目录写在
 * projectResources.resources[].gitFolder.folderUri 或 .folderUri 里，形如 file:///c%3A/code/fleet-studio。
 * 按会话的工作目录挑：包含它的项目里目录最深的那个。
 */

export interface AntigravityProject {
  id: string;
  name: string;
  /** 已经转成本机路径的项目目录 */
  folders: string[];
}

/** 读一个项目文件的内容；读不懂返回 null。 */
export function parseAntigravityProject(value: unknown): AntigravityProject | null {
  if (!isObject(value)) {
    return null;
  }
  const shape: ProjectShape = value;
  const { id, name } = shape;
  if (typeof id !== "string" || id === "") {
    return null;
  }
  const folders: string[] = [];
  const holder: { resources?: unknown } = isObject(shape.projectResources)
    ? shape.projectResources
    : {};
  const resources = holder.resources;
  if (Array.isArray(resources)) {
    for (const resource of resources) {
      if (!isObject(resource)) {
        continue;
      }
      const item: ResourceShape = resource;
      const git: { folderUri?: unknown } = isObject(item.gitFolder) ? item.gitFolder : {};
      const uri = git.folderUri ?? item.folderUri;
      if (typeof uri === "string") {
        const path = fileUriToPath(uri);
        if (path !== null) {
          folders.push(path);
        }
      }
    }
  }
  return { id, name: typeof name === "string" ? name : id, folders };
}

/** 挑包含 cwd 的项目里目录最深的那个；没有返回 null。Windows 路径不分大小写、斜杠方向不论。 */
export function pickAntigravityProject(
  projects: readonly AntigravityProject[],
  cwd: string,
): AntigravityProject | null {
  const target = comparable(cwd);
  let best: { project: AntigravityProject; depth: number } | null = null;
  for (const project of projects) {
    for (const folder of project.folders) {
      const base = comparable(folder);
      if (target === base || target.startsWith(`${base}/`)) {
        if (best === null || base.length > best.depth) {
          best = { project, depth: base.length };
        }
      }
    }
  }
  return best?.project ?? null;
}

/** file:///c%3A/code/x → c:/code/x；file:///home/a → /home/a。不是 file 地址返回 null。 */
export function fileUriToPath(uri: string): string | null {
  if (!uri.startsWith("file://")) {
    return null;
  }
  let rest: string;
  try {
    rest = decodeURIComponent(uri.slice("file://".length));
  } catch {
    return null;
  }
  // Windows 盘符路径是 /c:/...，去掉开头的斜杠。
  if (/^\/[a-zA-Z]:/.test(rest)) {
    rest = rest.slice(1);
  }
  return rest;
}

interface ProjectShape {
  id?: unknown;
  name?: unknown;
  projectResources?: unknown;
}

interface ResourceShape {
  gitFolder?: unknown;
  folderUri?: unknown;
}

function comparable(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
