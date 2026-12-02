import {
  API_PATHS,
  createGroupRequestSchema,
  createSessionRequestSchema,
  FleetError,
  listMessagesQuerySchema,
  listSessionsQuerySchema,
  patchSessionRequestSchema,
  sendMessageRequestSchema,
} from "@fleet/core";
import type { SessionsService } from "../../sessions/types.js";
import type { HttpApp, HttpAppDeps } from "../createApp.js";
import { parseOrThrow } from "../errors.js";
import { readJsonBody, requireCliToken } from "../guards.js";

/**
 * 第四版：会话名册与消息（docs/模块设计/服务层-接口.md 第四版一节）。
 * 读不要令牌；建会话、改名、移出、叫停、发消息都会改变状态，只认命令行令牌。
 * 路径里的 :ref 可以是名字或编号。
 */
export function registerSessionsRoutes(
  app: HttpApp,
  { sessions, token }: HttpAppDeps & { sessions: SessionsService },
): void {
  app.get(API_PATHS.agents, (c) => c.json(sessions.agents()));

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
