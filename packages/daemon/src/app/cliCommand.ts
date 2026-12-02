import { resolve } from "node:path";

/** 和命令行 home.ts 的默认数据目录一致：~/.fleet-studio。 */
const DEFAULT_HOME_DIR_NAME = ".fleet-studio";

/**
 * 告诉会话「怎么调用 fleet」的默认写法：按服务自己的安装位置生成完整命令，
 * 不依赖会话所在工具的 PATH 里有没有 fleet（反重力桌面端的命令行环境就不归 fleet 管）。
 * 数据目录不是默认的（例如单独起的一份测试服务）再带上 --home，保证会话连到的就是这份服务。
 * 斜杠统一写成正斜杠，PowerShell 和 bash 都认；路径里有空格才加引号。
 */
export function defaultSessionCliCommand(repoRoot: string, home: string, userHome: string): string {
  const entry = resolve(repoRoot, "packages", "cli", "dist", "main.js");
  const parts = ["node", quote(slashes(entry))];
  const defaultHome = resolve(userHome, DEFAULT_HOME_DIR_NAME);
  if (!samePath(resolve(home), defaultHome)) {
    parts.push("--home", quote(slashes(resolve(home))));
  }
  return parts.join(" ");
}

function slashes(path: string): string {
  return path.split("\\").join("/");
}

function quote(text: string): string {
  return /\s/.test(text) ? `"${text}"` : text;
}

function samePath(a: string, b: string): boolean {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
