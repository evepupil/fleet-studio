import type { DatabaseSync } from "node:sqlite";
import type { MessageRecord } from "@fleet/core";
import { readInteger, readString } from "./rowMappers.js";
import { mapMessageRow } from "./sessionRows.js";
import type { MessageQuery, MessageRepo, NewMessage } from "./types.js";

/** 单条语句最多绑定的编号个数；超过就分批，避开 SQLite 参数个数上限。 */
const BATCH_SIZE = 400;

/** 会话之间的消息。消息一旦写下，原话不改，只改送达状态。 */
export function createMessageRepo(db: DatabaseSync): MessageRepo {
  const getStmt = db.prepare("SELECT * FROM messages WHERE id = ?;");
  const insertStmt = db.prepare(
    `INSERT INTO messages (
       from_session_id, to_session_id, content, created_at, status, turn_id, delivered_at, error
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
  );
  const listQueuedStmt = db.prepare(
    "SELECT * FROM messages WHERE status = 'queued' ORDER BY id ASC;",
  );
  const queuedCountsStmt = db.prepare(
    `SELECT to_session_id, COUNT(*) AS n FROM messages
     WHERE status = 'queued' GROUP BY to_session_id;`,
  );

  const requeueStmt = db.prepare(
    `UPDATE messages SET status = 'queued', turn_id = NULL, delivered_at = NULL, error = NULL
     WHERE turn_id = ? AND status = 'delivered';`,
  );
  const markTurnFailedStmt = db.prepare(
    "UPDATE messages SET status = 'failed', error = ? WHERE turn_id = ? AND status = 'delivered';",
  );
  const failQueuedToStmt = db.prepare(
    "UPDATE messages SET status = 'failed', error = ? WHERE to_session_id = ? AND status = 'queued';",
  );

  function runInBatches(
    ids: readonly number[],
    sql: (placeholders: string) => string,
    head: (string | null)[],
  ): void {
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = ids.slice(i, i + BATCH_SIZE);
      db.prepare(sql(batch.map(() => "?").join(", "))).run(...head, ...batch);
    }
  }

  return {
    insert(message: NewMessage): MessageRecord {
      const result = insertStmt.run(
        message.fromSessionId,
        message.toSessionId,
        message.content,
        message.createdAt,
        message.status,
        message.turnId,
        message.deliveredAt,
        message.error,
      );
      return { ...message, id: Number(result.lastInsertRowid) };
    },

    get(id: number): MessageRecord | null {
      const row = getStmt.get(id);
      return row === undefined ? null : mapMessageRow(row);
    },

    listQueued(): MessageRecord[] {
      return listQueuedStmt.all().map(mapMessageRow);
    },

    queuedCounts(): Map<string, number> {
      const counts = new Map<string, number>();
      for (const row of queuedCountsStmt.all()) {
        counts.set(readString(row, "to_session_id", "messages"), readInteger(row, "n", "messages"));
      }
      return counts;
    },

    markDelivered(ids: readonly number[], turnId: string, at: string): void {
      runInBatches(
        ids,
        (placeholders) =>
          `UPDATE messages SET status = 'delivered', turn_id = ?, delivered_at = ?, error = NULL
           WHERE status = 'queued' AND id IN (${placeholders});`,
        [turnId, at],
      );
    },

    markFailed(ids: readonly number[], error: string): void {
      runInBatches(
        ids,
        (placeholders) =>
          `UPDATE messages SET status = 'failed', error = ? WHERE id IN (${placeholders});`,
        [error],
      );
    },

    markDeliveredDirect(ids: readonly number[], at: string): void {
      runInBatches(
        ids,
        (placeholders) =>
          `UPDATE messages SET status = 'delivered', turn_id = NULL, delivered_at = ?, error = NULL
           WHERE status = 'queued' AND id IN (${placeholders});`,
        [at],
      );
    },

    requeue(turnId: string): void {
      requeueStmt.run(turnId);
    },

    markTurnFailed(turnId: string, error: string): void {
      markTurnFailedStmt.run(error, turnId);
    },

    failQueuedTo(sessionId: string, error: string): void {
      failQueuedToStmt.run(error, sessionId);
    },

    query(query: MessageQuery): MessageRecord[] {
      const conditions: string[] = [];
      const values: (string | number)[] = [];
      if (query.between !== undefined) {
        const [a, b] = query.between;
        conditions.push(
          "((from_session_id = ? AND to_session_id = ?) OR (from_session_id = ? AND to_session_id = ?))",
        );
        values.push(a, b, b, a);
      } else if (query.involving !== undefined) {
        if (query.involving.length === 0) {
          return [];
        }
        const placeholders = query.involving.map(() => "?").join(", ");
        conditions.push(
          `(from_session_id IN (${placeholders}) OR to_session_id IN (${placeholders}))`,
        );
        values.push(...query.involving, ...query.involving);
      }
      if (query.before !== undefined) {
        conditions.push("id < ?");
        values.push(query.before);
      }
      const where = conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`;
      return db
        .prepare(`SELECT * FROM messages ${where} ORDER BY id DESC LIMIT ?;`)
        .all(...values, query.limit)
        .map(mapMessageRow);
    },
  };
}
