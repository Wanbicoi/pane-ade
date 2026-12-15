/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./index.ts";
import { createPaneStore } from "./pane-store.ts";

describe("pane store", () => {
  test("stores, lists, and deletes values per pane", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-store-"));
    const db = openDatabase(join(dir, "test.db"));
    try {
      await db.schema
        .createTable("feature_kv")
        .addColumn("feature_id", "text", (col) => col.notNull())
        .addColumn("key", "text", (col) => col.notNull())
        .addColumn("value", "text", (col) => col.notNull())
        .addColumn("updated_at", "integer", (col) => col.notNull())
        .addPrimaryKeyConstraint("feature_kv_pkey", ["feature_id", "key"])
        .execute();

      const store = createPaneStore(db, "alpha");
      await store.set("pane:1", { cwd: "/tmp" });
      expect(await store.get("pane:1")).toEqual({ cwd: "/tmp" });
      expect(await store.list("pane:")).toEqual(["pane:1"]);
      expect(await createPaneStore(db, "beta").get("pane:1")).toBeUndefined();
      await store.delete("pane:1");
      expect(await store.get("pane:1")).toBeUndefined();
    } finally {
      await db.destroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rejects values JSON cannot represent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-store-"));
    const db = openDatabase(join(dir, "test.db"));
    try {
      await db.schema
        .createTable("feature_kv")
        .addColumn("feature_id", "text", (col) => col.notNull())
        .addColumn("key", "text", (col) => col.notNull())
        .addColumn("value", "text", (col) => col.notNull())
        .addColumn("updated_at", "integer", (col) => col.notNull())
        .addPrimaryKeyConstraint("feature_kv_pkey", ["feature_id", "key"])
        .execute();

      const store = createPaneStore(db, "alpha");
      await expect(store.set("bad", undefined)).rejects.toThrow(/undefined/);
      expect(await store.get("bad")).toBeUndefined();
    } finally {
      await db.destroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("matches list prefixes literally", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-store-"));
    const db = openDatabase(join(dir, "test.db"));
    try {
      await db.schema
        .createTable("feature_kv")
        .addColumn("feature_id", "text", (col) => col.notNull())
        .addColumn("key", "text", (col) => col.notNull())
        .addColumn("value", "text", (col) => col.notNull())
        .addColumn("updated_at", "integer", (col) => col.notNull())
        .addPrimaryKeyConstraint("feature_kv_pkey", ["feature_id", "key"])
        .execute();

      const store = createPaneStore(db, "alpha");
      await store.set("a%b", 1);
      await store.set("axb", 2);
      await store.set("a_b", 3);
      await store.set("axxb", 4);
      await store.set("a\\b", 5);

      expect(await store.list("a%")).toEqual(["a%b"]);
      expect(await store.list("a_")).toEqual(["a_b"]);
      expect(await store.list("a\\")).toEqual(["a\\b"]);
      expect(await store.list("a")).toEqual(["a%b", "a\\b", "a_b", "axb", "axxb"]);
    } finally {
      await db.destroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
