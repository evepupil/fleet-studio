import {
  API_PATHS,
  createGroupRequestSchema,
  createSessionRequestSchema,
  FleetError,
  inboxRequestSchema,
  listMessagesQuerySchema,
  listSessionsQuerySchema,
  patchSessionRequestSchema,
  registerSessionRequestSchema,
  SSE_EVENTS,
  sendMessageRequestSchema,
  transcriptQuerySchema,
} from "@fleet/core";
import { streamSSE } from "hono/streaming";
import type { SessionsService } from "../../sessions/types.js";
import type { HttpApp, HttpAppDeps } from "../createApp.js";
import { parseOrThrow } from "../errors.js";
import { readJsonBody, requireCliToken } from "../guards.js";
import { createTrailingThrottle, startHeartbeat, waitForAbort } from "../sse.js";
import { createSseSender } from "../sseSender.js";

/** 会话推送的节流：变化密集时最快 300 毫秒推一次。 */
const SESSIONS_THROTTLE_MS = 300;

/**
 * 第四版：会话名册与消息（docs/模块设计/服务层-接口.md 第四版一节）。
 * 读不要令牌；建会话、改名、移出、叫停、发消息都会改变状态，只认命令行令牌。
 * 路径里的 :ref 可以是名字或编号。
 */
export function registerSessionsRoutes(
  app: HttpApp,
  { sessions, token, logger }: HttpAppDeps & { sessions: SessionsService },
): void {
  app.get(API_PATHS.agents, (c) => c.json(sessions.agents()));

  // 看板的会话页面订阅它：名册、消息、轮次有变化就推一个序号，页面据此重新拉（最快 300 毫秒一次）。
  app.get(API_PATHS.sessionsStream, (c) =>
    streamSSE(c, async (stream) => {
      const sender = createSseSender(stream, { onDisconnect: (reason) => logger.warn(reason) });
      let seq = 0;
      const throttle = createTrailingThrottle(SESSIONS_THROTTLE_MS, () => {
        seq += 1;
        sender.latest(SSE_EVENTS.sessions, () => ({ seq }));
      });
      // 先订阅再发第一条：发第一条期间的变化也会再推一次，不会漏
      const unsubscribe = sessions.onChange(() => throttle.trigger());
      try {
        if (!(await sender.send(SSE_EVENTS.sessions, { seq }))) return;
        const stopHeartbeat = startHeartbeat(sender);
        try {
          await waitForAbort(stream);
        } finally {
          stopHeartbeat();
        }
      } finally {
        unsubscribe();
        throttle.dispose();
        sender.dispose();
      }
    }),
  );

  app.get(`${API_PATHS.sessions}/:ref/transcript`, async (c) => {
    const query = parseOrThrow(transcriptQuerySchema.safeParse(c.req.query()));
    const result = await sessions.transcript(c.req.param("ref"), query.limit);
    if (result === null) {
      throw new FleetError("not_found", `名册里没有「${c.req.param("ref")}」`);
    }
    return c.json(result);
  });

  app.get(API_PATHS.sessionRoles, async (c) => c.json(await sessions.sessionRoles()));

  app.post(API_PATHS.groups, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const request = parseOrThrow(createGroupRequestSchema.safeParse(body));
    return c.json(await sessions.createGroup(request), 201);
  });

  app.get(API_PATHS.sessions, async (c) => {
    const query = parseOrThrow(listSessionsQuerySchema.safeParse(c.req.query()));
    return c.json(await sessions.list(query));
  });

  // 写在 /api/sessions/:ref 系列之前，免得 register 被当成会话名字。
  app.post(API_PATHS.sessionRegister, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const request = parseOrThrow(registerSessionRequestSchema.safeParse(body));
    return c.json(await sessions.register(request), 201);
  });

  // 取消息会把消息记成已送达，所以要令牌；挂着等的请求在客户端断开时放弃。
  app.post(API_PATHS.inbox, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const request = parseOrThrow(inboxRequestSchema.safeParse(body));
    return c.json(await sessions.inbox(request, c.req.raw.signal));
  });

  app.post(API_PATHS.sessions, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const request = parseOrThrow(createSessionRequestSchema.safeParse(body));
    return c.json(await sessions.create(request), 201);
  });

  app.get(`${API_PATHS.sessions}/:ref`, async (c) => {
    const detail = await sessions.get(c.req.param("ref"));
    if (detail === null) {
      throw new FleetError("not_found", `名册里没有「${c.req.param("ref")}」`);
    }
    return c.json(detail);
  });

  app.patch(`${API_PATHS.sessions}/:ref`, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const patch = parseOrThrow(patchSessionRequestSchema.safeParse(body));
    return c.json({ session: await sessions.patch(c.req.param("ref"), patch) });
  });

  app.delete(`${API_PATHS.sessions}/:ref`, requireCliToken(token), async (c) => {
    return c.json({ session: await sessions.remove(c.req.param("ref")) });
  });

  app.post(`${API_PATHS.sessions}/:ref/stop`, requireCliToken(token), async (c) => {
    return c.json({ session: await sessions.stopTurn(c.req.param("ref")) });
  });

  app.get(API_PATHS.messages, (c) => {
    const query = parseOrThrow(listMessagesQuerySchema.safeParse(c.req.query()));
    return c.json(sessions.messages(query));
  });

  app.post(API_PATHS.messages, requireCliToken(token), async (c) => {
    const body = await readJsonBody(c);
    const request = parseOrThrow(sendMessageRequestSchema.safeParse(body));
    return c.json(await sessions.send(request), 201);
  });
}
