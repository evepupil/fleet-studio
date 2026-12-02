/** 看板请求服务的几个小工具：拼查询串、发请求读 JSON、把服务的出错信息转成 Error。 */

const RECONNECT_DELAYS_SEC: readonly number[] = [1, 2, 4, 8, 10];
const FALLBACK_DELAY_SEC = 10;

/** SSE 断开后第 N 次重连前等多久：1、2、4、8 秒，之后每 10 秒。 */
export function reconnectDelayMs(attempt: number): number {
  const index = Math.min(attempt, RECONNECT_DELAYS_SEC.length - 1);
  return (RECONNECT_DELAYS_SEC[index] ?? FALLBACK_DELAY_SEC) * 1000;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function appendQuery(path: string, query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized.length > 0 ? `${path}?${serialized}` : path;
}

async function requestError(response: Response): Promise<Error> {
  const fallback = `请求失败（状态码 ${response.status}）`;
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload)) {
      const { error } = payload;
      if (isRecord(error)) {
        const { message } = error;
        if (typeof message === "string") {
          return new Error(message);
        }
      }
    }
  } catch {
    return new Error(fallback);
  }
  return new Error(fallback);
}

export async function requestJson<T>(
  url: string,
  guard: (value: unknown) => value is T,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw await requestError(response);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!guard(payload)) {
    throw new Error("返回的数据格式不对");
  }
  return payload;
}

/** 同 requestJson，但 404 时返回 null（查一条可能不存在的记录用）。 */
export async function requestJsonOrNull<T>(
  url: string,
  guard: (value: unknown) => value is T,
): Promise<T | null> {
  const response = await fetch(url);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw await requestError(response);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!guard(payload)) {
    throw new Error("返回的数据格式不对");
  }
  return payload;
}
