import { describe, expect, test } from "bun:test";
import { migrate, openDatabase } from "@pane-ade/db";
import { MIGRATIONS } from "./migrations/index.ts";
import { SERVER_MANIFESTS } from "./registry.generated.ts";

const declaredMigrationKeys = SERVER_MANIFESTS.flatMap((manifest) =>
  Object.keys(manifest.migrations ?? {}),
);

describe("composition/server SERVER_MANIFESTS", () => {
  test("pane ids are unique", () => {
    const ids = SERVER_MANIFESTS.map((manifest) => manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("pane migration keys are unique", () => {
    expect(new Set(declaredMigrationKeys).size).toBe(declaredMigrationKeys.length);
  });

  test("every migration runs on a fresh database", async () => {
    const db = openDatabase(":memory:");
    try {
      const results = await migrate(db, MIGRATIONS);
      expect(results.every((result) => result.status === "Success")).toBe(true);
      expect(results.map((result) => result.migrationName).sort()).toEqual(
        Object.keys(MIGRATIONS).sort(),
      );
      // NOTE: A manifest that declares a migration the composed set drops would never run it.
      expect(
        declaredMigrationKeys.filter(
          (key) => !results.some((result) => result.migrationName === key),
        ),
      ).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
