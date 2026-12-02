import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { WINDOWS_ONLY_REASON, WINDOWS_ONLY_TESTS } from "./scripts/windows-only-tests.mjs";

// 只能在 Windows 上跑的测试文件，在别的平台上跳过，并在开头说一声跳过了哪些、为什么。
const skipWindowsOnly = process.platform !== "win32";
if (skipWindowsOnly) {
  console.log(
    `跳过 ${WINDOWS_ONLY_TESTS.length} 个只能在 Windows 上跑的测试文件：${WINDOWS_ONLY_REASON}`,
  );
}

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...(skipWindowsOnly ? WINDOWS_ONLY_TESTS : [])],
    environment: "node",
    testTimeout: 20000,
  },
  resolve: {
    alias: {
      "@fleet/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@fleet/testkit": fileURLToPath(new URL("./packages/testkit/src/index.ts", import.meta.url)),
    },
  },
});
