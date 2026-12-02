import { type AgentView, API_PATHS } from "@fleet/core";
import type { FleetClient } from "../client.js";

/**
 * 从服务取各家 agent 的身份变量、存档变量。取不到（服务版本旧、一时出错）时返回空表：
 * 这样认不出发送者，服务会要求写 --from，绝不会因此被当成用户；也不会挡住发消息本身。
 */
export async function fetchAgents(client: FleetClient): Promise<AgentView[]> {
  try {
    return await client.getJson<AgentView[]>(API_PATHS.agents);
  } catch {
    return [];
  }
}
