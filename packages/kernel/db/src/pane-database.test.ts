import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openPaneDatabase, openReadonlyDatabase } from "./index.ts";

interface Notes {
  note: { id: string };
}

const dirs: string[] = [];
function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-db-"));
  dirs.push(dir);
  return join(dir, "pane.db");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("pane databases", () => {
  test("a pane database keeps its schema and migrations apart from other files", async () => {
    const db = openPaneDatabase<Notes>(tempFile());
    await migrate(db, {
      "0001_note": {
        async up(trx) {
          await trx.schema.createTable("note").addColumn("id", "text").execute();
        },
      },
    });
    await db.insertInto("note").values({ id: "a" }).execute();
    expect(await db.selectFrom("note").selectAll().execute()).toEqual([{ id: "a" }]);
    await db.destroy();
  });

  test("closing a handle finalizes its statements, so the file is released and its journal is gone", async () => {
    const path = tempFile();
    const db = openPaneDatabase<Notes>(path);
    await migrate(db, {
      "0001_note": {
        async up(trx) {
          await trx.schema.createTable("note").addColumn("id", "text").execute();
        },
      },
    });
    await db.selectFrom("note").selectAll().execute();
    await db.destroy();
    expect(existsSync(`${path}-wal`)).toBe(false);
  });

  test("a read-only handle reads the file and refuses a write", async () => {
    const path = tempFile();
    const writer = openPaneDatabase<Notes>(path);
    await migrate(writer, {
      "0001_note": {
        async up(trx) {
          await trx.schema.createTable("note").addColumn("id", "text").execute();
        },
      },
    });
    await writer.insertInto("note").values({ id: "a" }).execute();

    const reader = openReadonlyDatabase<Notes>(path);
    expect(await reader.selectFrom("note").selectAll().execute()).toEqual([{ id: "a" }]);
    await expect(reader.insertInto("note").values({ id: "b" }).execute()).rejects.toThrow(
      /readonly/i,
    );
    await reader.destroy();
    await writer.destroy();
  });

  test("a read-only open fails when the file does not exist", () => {
    expect(() => openReadonlyDatabase<Notes>(tempFile())).toThrow();
  });
});
