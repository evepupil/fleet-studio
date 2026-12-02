import type { DatabaseSync } from "node:sqlite";
import type { TurnRecord } from "@fleet/core";
import { mapTurnRow } from "./sessionRows.js";
import type { TurnPatch, TurnRepo } from "./types.js";

/** 会话的轮次。update 只改 patch 里出现的键；用量拆成数字列存，和苦工的运行表一致。 */
export function createTurnRepo(db: DatabaseSync): TurnRepo {
  const getStmt = db.prepare("SELECT * FROM session_turns WHERE id = ?;");
  const insertStmt = db.prepare(
    `INSERT INTO session_turns (
       id, session_id, seq, prompt, status, started_at, ended_at, pid, process_image, spawned_at,
       exit_code, killed_by, final_text, input_tokens, output_tokens, cache_read_tokens,
       cache_write_tokens, total_tokens, cost_usd, error_message, baseline_steps, reported_usage_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
  );
  const listRunningStmt = db.prepare(
    "SELECT * FROM session_turns WHERE status = 'running' ORDER BY started_at ASC;",
  );
  const listBySessionStmt = db.prepare(
    "SELECT * FROM session_turns WHERE session_id = ? ORDER BY seq DESC LIMIT ?;",
  );

  return {
    get(id: string): TurnRecord | null {
      const row = getStmt.get(id);
      return row === undefined ? null : mapTurnRow(row);
    },

    insert(turn: TurnRecord): void {
      insertStmt.run(
        turn.id,
        turn.sessionId,
        turn.seq,
        turn.prompt,
        turn.status,
        turn.startedAt,
        turn.endedAt,
        turn.pid,
        turn.processImage,
        turn.spawnedAt,
        turn.exitCode,
        turn.killedBy,
        turn.finalText,
        turn.usage.inputTokens,
        turn.usage.outputTokens,
        turn.usage.cacheReadTokens,
        turn.usage.cacheWriteTokens,
        turn.usage.totalTokens,
        turn.usage.costUsd,
        turn.errorMessage,
        turn.baselineSteps,
        turn.reportedUsage === null ? null : JSON.stringify(turn.reportedUsage),
      );
    },

    update(id: string, patch: TurnPatch): void {
      const assignments: string[] = [];
      const values: (string | number | null)[] = [];
      const set = (column: string, value: string | number | null): void => {
        assignments.push(`${column} = ?`);
        values.push(value);
      };
      if (patch.status !== undefined) set("status", patch.status);
      if (patch.endedAt !== undefined) set("ended_at", patch.endedAt);
      if (patch.pid !== undefined) set("pid", patch.pid);
      if (patch.processImage !== undefined) set("process_image", patch.processImage);
      if (patch.spawnedAt !== undefined) set("spawned_at", patch.spawnedAt);
      if (patch.exitCode !== undefined) set("exit_code", patch.exitCode);
      if (patch.killedBy !== undefined) set("killed_by", patch.killedBy);
      if (patch.finalText !== undefined) set("final_text", patch.finalText);
      if (patch.errorMessage !== undefined) set("error_message", patch.errorMessage);
      if (patch.baselineSteps !== undefined) set("baseline_steps", patch.baselineSteps);
      if (patch.reportedUsage !== undefined) {
        set(
          "reported_usage_json",
          patch.reportedUsage === null ? null : JSON.stringify(patch.reportedUsage),
        );
      }
      if (patch.usage !== undefined) {
        set("input_tokens", patch.usage.inputTokens);
        set("output_tokens", patch.usage.outputTokens);
        set("cache_read_tokens", patch.usage.cacheReadTokens);
        set("cache_write_tokens", patch.usage.cacheWriteTokens);
        set("total_tokens", patch.usage.totalTokens);
        set("cost_usd", patch.usage.costUsd);
      }
      if (assignments.length === 0) {
        return;
      }
      db.prepare(`UPDATE session_turns SET ${assignments.join(", ")} WHERE id = ?;`).run(
        ...values,
        id,
      );
    },

    listRunning(): TurnRecord[] {
      return listRunningStmt.all().map(mapTurnRow);
    },

    listBySession(sessionId: string, limit: number): TurnRecord[] {
      return listBySessionStmt.all(sessionId, limit).map(mapTurnRow);
    },
  };
}
