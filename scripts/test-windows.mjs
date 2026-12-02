/**
 * 在 Windows 本机单线程跑只能在 Windows 上跑的那一小撮测试（清单见 windows-only-tests.mjs）。
 * 门禁的最后一步。只用 Node 内置模块。
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WINDOWS_ONLY_TESTS } from "./windows-only-tests.mjs";

if (process.platform !== "win32") {
  console.error("这一小撮测试只能在 Windows 上跑");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(
  process.execPath,
  [vitest, "run", ...WINDOWS_ONLY_TESTS, "--maxWorkers=1"],
  { cwd: root, stdio: "inherit" },
);
process.exit(result.status ?? 1);
