import { execFile } from "node:child_process";

export interface QuickResult {
  /** 进程退出码；被超时结束或没能启动为 null */
  code: number | null;
  stdout: string;
  stderr: string;
  /** 没能启动时的原因 */
  spawnError: string | null;
}

/**
 * 跑一条很快就结束的命令（查哪些会话被人开着、调反重力桌面端的内部命令），收齐输出。
 * 不经过 shell，参数原样进 argv；超时就结束它，不让一条卡住的命令拖住送达。
 */
export function runQuick(
  executable: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  timeoutMs: number,
): Promise<QuickResult> {
  return new Promise((resolve) => {
    execFile(
      executable,
      [...args],
      { env: { ...env }, timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr, spawnError: null });
          return;
        }
        const code = typeof error.code === "number" ? error.code : null;
        const spawnError = typeof error.code === "string" ? error.message : null;
        resolve({ code, stdout, stderr, spawnError });
      },
    );
  });
}
