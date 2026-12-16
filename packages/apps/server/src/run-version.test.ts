import { describe, expect, test } from "bun:test";
import { MIGRATIONS } from "@pane-ade/composition/server";
import { migrate, openDatabase } from "@pane-ade/db";
import { recordRunVersion } from "./run-version.ts";

async function database() {
  const db = openDatabase(":memory:");
  await migrate(db, MIGRATIONS);
  return db;
}

// @unit server.record-run-version-test Every run of an upgraded version names the version before it
describe("recordRunVersion", () => {
  test("a first install is not an upgrade", async () => {
    expect(await recordRunVersion(await database(), "0.1.0")).toBeNull();
  });

  test("every run of a new version names the one before, until the next upgrade", async () => {
    const db = await database();
    await recordRunVersion(db, "0.1.0");
    expect(await recordRunVersion(db, "0.2.0")).toBe("0.1.0");
    expect(await recordRunVersion(db, "0.2.0")).toBe("0.1.0");
    expect(await recordRunVersion(db, "0.3.0")).toBe("0.2.0");
  });

  test("a downgrade is not an upgrade", async () => {
    const db = await database();
    await recordRunVersion(db, "0.2.0");
    await recordRunVersion(db, "0.3.0");
    expect(await recordRunVersion(db, "0.2.0")).toBeNull();
  });
});
