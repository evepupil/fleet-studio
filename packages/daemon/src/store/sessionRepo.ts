import type { DatabaseSync } from "node:sqlite";
import type { SessionRecord } from "@fleet/core";
import { mapSessionRow } from "./sessionRows.js";
import type { SessionListFilter, SessionPatch, SessionRepo } from "./types.js";

/** 会话名册。update 只改 patch 里出现的键。 */
export function createSessionRepo(db: DatabaseSync): SessionRepo {
  const getStmt = db.prepare("SELECT * FROM sessions WHERE id = ?;");
  const insertStmt = db.prepare(
    `INSERT INTO sessions (
       id, name, role, description, group_name, project_key, agent, agent_ref, cwd, model,
       agent_env_json, extra_args_json, origin, created_at, removed_at, latest_turn_seq, workflow
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
  );
  const listAllStmt = db.prepare("SELECT * FROM sessions ORDER BY created_at ASC;");

  return {
    get(id: string): SessionRecord | null {
      const row = getStmt.get(id);
      return row === undefined ? null : mapSessionRow(row);
    },

    insert(session: SessionRecord): void {
      insertStmt.run(
        session.id,
        session.name,
        session.role,
        session.description,
        session.groupName,
        session.projectKey,
        session.agent,
        session.agentRef,
        session.cwd,
        session.model,
        JSON.stringify(session.agentEnv),
        JSON.stringify(session.extraArgs),
        session.origin,
        session.createdAt,
        session.removedAt,
        session.latestTurnSeq,
        session.workflow,
      );
    },

    update(id: string, patch: SessionPatch): void {
      const assignments: string[] = [];
      const values: (string | number | null)[] = [];
      if (patch.name !== undefined) {
        assignments.push("name = ?");
        values.push(patch.name);
      }
      if (patch.description !== undefined) {
        assignments.push("description = ?");
        values.push(patch.description);
      }
      if (patch.agentRef !== undefined) {
        assignments.push("agent_ref = ?");
        values.push(patch.agentRef);
      }
      if (patch.removedAt !== undefined) {
        assignments.push("removed_at = ?");
        values.push(patch.removedAt);
      }
      if (patch.latestTurnSeq !== undefined) {
        assignments.push("latest_turn_seq = ?");
        values.push(patch.latestTurnSeq);
      }
      if (assignments.length === 0) {
        return;
      }
      db.prepare(`UPDATE sessions SET ${assignments.join(", ")} WHERE id = ?;`).run(...values, id);
    },

    list(filter: SessionListFilter): SessionRecord[] {
      const conditions: string[] = [];
      const values: string[] = [];
      if (!filter.includeRemoved) {
        conditions.push("removed_at IS NULL");
      }
      if (filter.projectKey !== undefined) {
        conditions.push("project_key = ?");
        values.push(filter.projectKey);
      }
      if (filter.groupName !== undefined) {
        conditions.push("group_name = ?");
        values.push(filter.groupName);
      }
      const where = conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`;
      return db
        .prepare(
          `SELECT * FROM sessions ${where} ORDER BY project_key ASC, group_name ASC, created_at ASC;`,
        )
        .all(...values)
        .map(mapSessionRow);
    },

    listAll(): SessionRecord[] {
      return listAllStmt.all().map(mapSessionRow);
    },
  };
}
