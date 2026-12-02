import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CliAgentFile, parseCliAgentFile } from "../../src/agents/description.js";

/** 读仓库自带的 agents/<编号>.json 描述文件（测试按真实的描述文件来）。 */
export function repoAgent(id: string): CliAgentFile {
  const path = fileURLToPath(new URL(`../../../../agents/${id}.json`, import.meta.url));
  const parsed = parseCliAgentFile(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.ok) {
    throw new Error(`仓库里的 ${id}.json 不合格：${parsed.error}`);
  }
  return parsed.spec;
}
