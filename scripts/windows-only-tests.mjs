/**
 * 只能在 Windows 上跑的测试文件。门禁在 cicd mac 上跑全量时跳过它们（vitest.config.ts 读这份清单），
 * 这一小撮另用 `pnpm test:windows` 在本机单线程跑（scripts/test-windows.mjs）。
 *
 * 为什么只能在 Windows 上跑（2026-12-02 在 mac 上逐条看过失败原因）：
 * - 测试里写死了 Windows 平台或路径：引擎、命令行的测试按 win32 校验目录，mac 的 /var/... 被当成不是绝对路径；
 * - 用到 Windows 才有的东西：tasklist、taskkill、rundll32、node.exe 映像名；
 * - 路径比较没考虑 macOS 的 /var → /private/var 别名。
 * 以后把这些测试改成跨平台的，就从清单里拿掉。
 */
export const WINDOWS_ONLY_TESTS = [
  "packages/cli/test/commands/open.test.ts",
  "packages/cli/test/commands/ps.test.ts",
  "packages/cli/test/commands/run.test.ts",
  "packages/cli/test/daemon/discover.test.ts",
  "packages/daemon/test/engine/cancel.test.ts",
  "packages/daemon/test/engine/dispatcher.test.ts",
  "packages/daemon/test/engine/engine.test.ts",
  "packages/daemon/test/engine/submit.test.ts",
  "packages/daemon/test/engine/timelineStore.test.ts",
  "packages/daemon/test/http/static.test.ts",
  "packages/daemon/test/integration/adjustCapacity.test.ts",
  "packages/daemon/test/integration/cancelWorker.test.ts",
  "packages/daemon/test/integration/continuation.test.ts",
  "packages/daemon/test/integration/fairQueue.test.ts",
  "packages/daemon/test/integration/priority.test.ts",
  "packages/daemon/test/integration/retryStorm.test.ts",
  "packages/daemon/test/integration/runTimeout.test.ts",
  "packages/daemon/test/integration/snapshotQueue.test.ts",
  "packages/daemon/test/process/processHost.test.ts",
  "packages/daemon/test/process/runtimeResolver.test.ts",
];

export const WINDOWS_ONLY_REASON =
  "测试里写死了 Windows 平台或路径，或用到 tasklist、taskkill、rundll32（见 scripts/windows-only-tests.mjs）";
