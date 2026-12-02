/**
 * 反重力桌面端的入口信息在 ~/.gemini/antigravity/daemon/hub_<端口>.json（调研 5.1）：
 * pid、httpPort、httpsPort、lsVersion、csrfToken。目录里会留着旧文件，取 pid 还活着的那个。
 * 访问口令每次启动桌面端都会变：每次现读，只放进子进程环境和请求头，绝不写进日志、库或返回值。
 */

export interface AntigravityHub {
  pid: number;
  httpPort: number;
  csrfToken: string;
}

/** 读一个 hub 文件的内容；缺字段返回 null。 */
export function parseAntigravityHub(value: unknown): AntigravityHub | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const shape: { pid?: unknown; httpPort?: unknown; csrfToken?: unknown } = value;
  if (
    typeof shape.pid !== "number" ||
    typeof shape.httpPort !== "number" ||
    typeof shape.csrfToken !== "string" ||
    shape.csrfToken === ""
  ) {
    return null;
  }
  return { pid: shape.pid, httpPort: shape.httpPort, csrfToken: shape.csrfToken };
}

/** 几个 hub 里取进程还活着的；有多个活着的取端口记录里排在最后的那个（最新写入的文件由调用方排在后面）。 */
export function pickLiveHub(
  hubs: readonly AntigravityHub[],
  alivePids: ReadonlySet<number>,
): AntigravityHub | null {
  let picked: AntigravityHub | null = null;
  for (const hub of hubs) {
    if (alivePids.has(hub.pid)) {
      picked = hub;
    }
  }
  return picked;
}
