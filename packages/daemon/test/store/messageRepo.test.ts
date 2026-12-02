import { describe, expect, it } from "vitest";
import { createRepos } from "../../src/store/createRepos.js";
import { createProjectRecord } from "./factories.js";
import { createNewMessage, createSessionRecord } from "./sessionFactories.js";

function setup() {
  const repos = createRepos(":memory:");
  repos.projects.insert(createProjectRecord({ key: "p1" }));
  for (const id of ["s1", "s2", "s3"]) {
    repos.sessions.insert(createSessionRecord({ id, name: id }));
  }
  return repos;
}

describe("messageRepo", () => {
  it("insert 返回自增编号；用户发的消息 fromSessionId 为 null 能往返", () => {
    const { messages } = setup();
    const a = messages.insert(createNewMessage({ content: "a" }));
    const b = messages.insert(createNewMessage({ fromSessionId: "s2", content: "b" }));
    expect(b.id).toBe(a.id + 1);
    expect(a.fromSessionId).toBeNull();
    expect(messages.get(a.id)).toEqual(a);
    expect(messages.get(b.id)).toEqual(b);
    expect(messages.get(999)).toBeNull();
  });

  it("listQueued 只给排队的，按编号升序；queuedCounts 按收件人分组", () => {
    const { messages } = setup();
    const m1 = messages.insert(createNewMessage({ toSessionId: "s1" }));
    const m2 = messages.insert(createNewMessage({ toSessionId: "s2" }));
    const m3 = messages.insert(createNewMessage({ toSessionId: "s1" }));
    messages.insert(createNewMessage({ toSessionId: "s3", status: "failed", error: "x" }));
    expect(messages.listQueued().map((m) => m.id)).toEqual([m1.id, m2.id, m3.id]);
    expect(messages.queuedCounts()).toEqual(
      new Map([
        ["s1", 2],
        ["s2", 1],
      ]),
    );
  });

  it("markDelivered 写状态、轮次、送达时间并清掉错误", () => {
    const { messages } = setup();
    const m = messages.insert(createNewMessage({ error: "旧错误" }));
    const other = messages.insert(createNewMessage());
    messages.markDelivered([m.id], "s1.1", "2026-01-02T00:00:00.000Z");
    expect(messages.get(m.id)).toEqual({
      ...m,
      status: "delivered",
      turnId: "s1.1",
      deliveredAt: "2026-01-02T00:00:00.000Z",
      error: null,
    });
    expect(messages.get(other.id)?.status).toBe("queued");
    expect(() => messages.markDelivered([], "s1.1", "t")).not.toThrow();
  });

  it("markFailed 把指定消息记成失败", () => {
    const { messages } = setup();
    const m = messages.insert(createNewMessage());
    const other = messages.insert(createNewMessage());
    messages.markFailed([m.id], "送不进去");
    expect(messages.get(m.id)).toMatchObject({ status: "failed", error: "送不进去" });
    expect(messages.get(other.id)?.status).toBe("queued");
  });

  it("markDelivered 超过一批的编号也能全部处理", () => {
    const { messages } = setup();
    const ids: number[] = [];
    for (let i = 0; i < 850; i++) {
      ids.push(messages.insert(createNewMessage()).id);
    }
    messages.markFailed(ids, "批量");
    expect(messages.listQueued()).toEqual([]);
  });

  it("markTurnFailed 只改这一轮里已送达的消息", () => {
    const { messages } = setup();
    const delivered = messages.insert(
      createNewMessage({ status: "delivered", turnId: "s1.1", deliveredAt: "t" }),
    );
    const otherTurn = messages.insert(
      createNewMessage({ status: "delivered", turnId: "s1.2", deliveredAt: "t" }),
    );
    const queued = messages.insert(createNewMessage());
    messages.markTurnFailed("s1.1", "轮次出错");
    expect(messages.get(delivered.id)).toMatchObject({ status: "failed", error: "轮次出错" });
    expect(messages.get(otherTurn.id)?.status).toBe("delivered");
    expect(messages.get(queued.id)?.status).toBe("queued");
  });

  it("failQueuedTo 只改发给该会话、还排着的消息", () => {
    const { messages } = setup();
    const q1 = messages.insert(createNewMessage({ toSessionId: "s1" }));
    const q2 = messages.insert(createNewMessage({ toSessionId: "s2" }));
    const done = messages.insert(
      createNewMessage({
        toSessionId: "s1",
        status: "delivered",
        turnId: "s1.1",
        deliveredAt: "t",
      }),
    );
    messages.failQueuedTo("s1", "已移出");
    expect(messages.get(q1.id)).toMatchObject({ status: "failed", error: "已移出" });
    expect(messages.get(q2.id)?.status).toBe("queued");
    expect(messages.get(done.id)?.status).toBe("delivered");
  });

  describe("query", () => {
    function seed() {
      const { messages } = setup();
      const m1 = messages.insert(createNewMessage({ fromSessionId: "s1", toSessionId: "s2" }));
      const m2 = messages.insert(createNewMessage({ fromSessionId: "s2", toSessionId: "s1" }));
      const m3 = messages.insert(createNewMessage({ fromSessionId: "s1", toSessionId: "s3" }));
      const m4 = messages.insert(createNewMessage({ fromSessionId: null, toSessionId: "s2" }));
      return { messages, m1, m2, m3, m4 };
    }
    const ids = (r: { id: number }[]): number[] => r.map((m) => m.id);

    it("不筛时新的在前并遵守 limit", () => {
      const { messages, m1, m2, m3, m4 } = seed();
      expect(ids(messages.query({ limit: 10 }))).toEqual([m4.id, m3.id, m2.id, m1.id]);
      expect(ids(messages.query({ limit: 2 }))).toEqual([m4.id, m3.id]);
    });

    it("involving 发件或收件命中任一会话即可", () => {
      const { messages, m1, m2, m3, m4 } = seed();
      expect(ids(messages.query({ involving: ["s3"], limit: 10 }))).toEqual([m3.id]);
      expect(ids(messages.query({ involving: ["s1", "s3"], limit: 10 }))).toEqual([
        m3.id,
        m2.id,
        m1.id,
      ]);
      expect(ids(messages.query({ involving: ["s2"], limit: 10 }))).toEqual([m4.id, m2.id, m1.id]);
    });

    it("involving 为空数组返回空", () => {
      const { messages } = seed();
      expect(messages.query({ involving: [], limit: 10 })).toEqual([]);
    });

    it("between 两个方向都算，且只限这一对", () => {
      const { messages, m1, m2 } = seed();
      expect(ids(messages.query({ between: ["s1", "s2"], limit: 10 }))).toEqual([m2.id, m1.id]);
      expect(ids(messages.query({ between: ["s2", "s1"], limit: 10 }))).toEqual([m2.id, m1.id]);
      expect(messages.query({ between: ["s2", "s3"], limit: 10 })).toEqual([]);
    });

    it("before 翻页只看编号更小的", () => {
      const { messages, m1, m2, m3 } = seed();
      expect(ids(messages.query({ before: m3.id, limit: 10 }))).toEqual([m2.id, m1.id]);
      expect(ids(messages.query({ between: ["s1", "s2"], before: m2.id, limit: 10 }))).toEqual([
        m1.id,
      ]);
    });
  });
});
