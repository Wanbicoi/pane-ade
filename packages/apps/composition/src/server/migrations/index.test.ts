import { describe, expect, test } from "bun:test";
import type { Migration } from "@pane-ade/db";
import { composeMigrations, MIGRATIONS } from "./index.ts";

const migration: Migration = {
  async up() {},
  async down() {},
};

describe("composeMigrations", () => {
  test("rejects a key two sets both claim", () => {
    expect(() =>
      composeMigrations({ "0001_shared": migration }, { "0001_shared": migration }),
    ).toThrow('migration key "0001_shared" is registered twice');
  });

  test("keeps every key when they are distinct", () => {
    const composed = composeMigrations({ "0001_a": migration }, { "0002_b": migration });
    expect(Object.keys(composed).sort()).toEqual(["0001_a", "0002_b"]);
  });

  test("the real set has no duplicate keys", () => {
    const keys = Object.keys(MIGRATIONS);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
