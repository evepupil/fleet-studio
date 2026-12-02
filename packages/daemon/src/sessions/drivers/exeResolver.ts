import { stat } from "node:fs/promises";
import { basename, delimiter, join } from "node:path";
import { FleetError } from "@fleet/core";
import { findNpmBinEntry } from "../../process/runtimeResolver.js";
import type { ResolvedCommand } from "../../process/types.js";
import { readEnvVar } from "../sessionEnv.js";

/**
 * 找命令行类 agent 的可执行文件。配置里写死了就用配置的；没写就在 PATH 里找。
 * Windows 上只认 .exe：.cmd / .bat 外壳会在第一个换行处截断多行的话（调研 pi-运行时 第 1 节同理）。
 */
export async function resolveAgentExecutable(
  name: string,
  override: readonly string[] | null,
  pathValue: string | undefined,
  platform: "win32" | "posix",
  npmPackage: { name: string; bin: string } | null = null,
): Promise<ResolvedCommand> {
  if (override !== null && override.length > 0) {
    const [executable, ...prefixArgs] = override;
    if (executable === undefined) {
      throw new FleetError("runtime_unavailable", `${name} 的命令配置是空的`);
    }
    return { executable, prefixArgs, image: basename(executable).toLowerCase() };
  }
  const fileName = platform === "win32" ? `${name}.exe` : name;
  for (const dir of (pathValue ?? "").split(platform === "win32" ? ";" : delimiter)) {
    if (dir.trim() === "") {
      continue;
    }
    const candidate = join(dir.trim(), fileName);
    if (await isFile(candidate)) {
      return { executable: candidate, prefixArgs: [], image: fileName.toLowerCase() };
    }
  }
  // PATH 里只有 .cmd 外壳时，从 npm 全局包里找真正的入口；是脚本就用 node 跑，参数照样原样进 argv。
  if (npmPackage !== null) {
    const entry = await findNpmBinEntry(npmPackage.name, npmPackage.bin);
    if (entry !== null) {
      if (/\.(?:c|m)?js$/i.test(entry)) {
        return {
          executable: process.execPath,
          prefixArgs: [entry],
          image: platform === "win32" ? "node.exe" : "node",
        };
      }
      return { executable: entry, prefixArgs: [], image: basename(entry).toLowerCase() };
    }
  }
  throw new FleetError(
    "runtime_unavailable",
    `在 PATH 里找不到 ${fileName}；装好后重试，或在配置 sessions.agents 里写明命令`,
  );
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** 环境变量名在 Windows 上不分大小写：Path、PATH 都可能出现。 */
export function readPathVar(env: Readonly<Record<string, string>>): string | undefined {
  return readEnvVar(env, "PATH");
}
