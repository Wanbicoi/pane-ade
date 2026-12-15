/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getSetting, openDatabase, setSetting } from "./index.ts";

describe("settings", () => {
  test("round-trips JSON and rejects undefined", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-settings-"));
    const db = openDatabase(join(dir, "test.db"));
    try {
      await db.schema
        .createTable("settings")
        .addColumn("key", "text", (col) => col.primaryKey())
        .addColumn("value", "text", (col) => col.notNull())
        .execute();

      await setSetting(db, "theme", { id: "dark" });
      expect(await getSetting<{ id: string } | null>(db, "theme", null)).toEqual({ id: "dark" });
      await expect(setSetting(db, "missing", undefined)).rejects.toThrow(/undefined/);
      expect(await getSetting(db, "missing", "fallback")).toBe("fallback");
    } finally {
      await db.destroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
