import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { openDatabase, withTransaction } from "@pane-ade/db";
import { KeyedMutex } from "./mutex.ts";
import { WorkspaceOperations } from "./operations.ts";
import { createTestTables } from "./test-support.ts";

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  await db.schema
    .createTable("settings")
    .addColumn("key", "text", (col) => col.primaryKey())
    .addColumn("value", "text", (col) => col.notNull())
    .execute();
  const operations = new WorkspaceOperations(db, new KeyedMutex());
  return { db, operations };
}

describe("WorkspaceOperations", () => {
  test("serializes two operations on one scope", async () => {
    const { db, operations } = await setup();
    try {
      const order: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = operations.run(["w_1"], async () => {
        order.push("first:start");
        await gate;
        order.push("first:end");
      });
      const second = operations.run(["w_1"], async () => {
        order.push("second:start");
      });
      await Promise.resolve();
      expect(order).toEqual(["first:start"]);
      release();
      await Promise.all([first, second]);
      expect(order).toEqual(["first:start", "first:end", "second:start"]);
    } finally {
      await db.destroy();
    }
  });

  test("takes cross-scope locks in sorted order", async () => {
    const { db, operations } = await setup();
    try {
      const order: string[] = [];
      const forward = operations.run(["a", "b"], async (op) => {
        order.push(op.scopes.join(","));
      });
      const backward = operations.run(["b", "a"], async (op) => {
        order.push(op.scopes.join(","));
      });
      await Promise.all([forward, backward]);
      expect(order).toEqual(["a,b", "a,b"]);
    } finally {
      await db.destroy();
    }
  });

  test("a nested run on a held scope throws instead of hanging", async () => {
    const { db, operations } = await setup();
    try {
      await expect(
        operations.run(["w_1"], async () => operations.run(["w_1"], async () => undefined)),
      ).rejects.toThrow(PaneAdeError);
    } finally {
      await db.destroy();
    }
  });

  test("a nested run on another scope is allowed", async () => {
    const { db, operations } = await setup();
    try {
      const result = await operations.run(["w_1"], async () =>
        operations.run(["w_2"], async (op) => op.scopes.join(",")),
      );
      expect(result).toBe("w_2");
    } finally {
      await db.destroy();
    }
  });

  test("opens one transaction per operation and rejects a second", async () => {
    const { db, operations } = await setup();
    try {
      await operations.run(["w_1"], async (op) => {
        await op.transaction(async () => undefined);
        expect(() => op.transaction(async () => undefined)).toThrow(PaneAdeError);
      });
    } finally {
      await db.destroy();
    }
  });

  test("runs after-commit callbacks once per key, in insertion order", async () => {
    const { db, operations } = await setup();
    try {
      const seen: string[] = [];
      await operations.run(["w_1"], async (op) => {
        await op.transaction(async (trx) => {
          await trx.insertInto("settings").values({ key: "k", value: "1" }).execute();
        });
        op.afterCommit("layout:w_1", () => {
          seen.push("layout");
        });
        op.afterCommit("dock", () => {
          seen.push("dock");
        });
        op.afterCommit("layout:w_1", () => {
          seen.push("layout-again");
        });
      });
      expect(seen).toEqual(["layout-again", "dock"]);
    } finally {
      await db.destroy();
    }
  });

  test("a failed task emits nothing and rolls the writes back", async () => {
    const { db, operations } = await setup();
    try {
      let notified = 0;
      await expect(
        operations.run(["w_1"], async (op) => {
          op.afterCommit("settings", () => {
            notified += 1;
          });
          await op.transaction(async (trx) => {
            await trx.insertInto("settings").values({ key: "k", value: "1" }).execute();
            throw new Error("injected");
          });
        }),
      ).rejects.toThrow("injected");
      expect(notified).toBe(0);
      expect(await db.selectFrom("settings").selectAll().execute()).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a plain task can read outside a transaction", async () => {
    const { db, operations } = await setup();
    try {
      await withTransaction(db, (trx) =>
        trx.insertInto("settings").values({ key: "k", value: "1" }).execute(),
      );
      const value = await operations.run(["w_1"], async (op) => {
        expect(op.scopes).toEqual(["w_1"]);
        return db.selectFrom("settings").select("value").executeTakeFirst();
      });
      expect(value?.value).toBe("1");
    } finally {
      await db.destroy();
    }
  });

  test("a commit listener may start an operation on the scope that notified it", async () => {
    const { db, operations } = await setup();
    try {
      let follow: Promise<void> | undefined;
      await operations.run(["w_1"], async (op) => {
        op.afterCommit("again", () => {
          follow = operations.run(["w_1"], async () => {});
        });
      });
      await expect(follow).resolves.toBeUndefined();
    } finally {
      await db.destroy();
    }
  });
});
