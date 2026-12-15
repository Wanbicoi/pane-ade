import { describe, expect, test } from "bun:test";
import { watchedPaths } from "./watched-paths.ts";

describe("watchedPaths", () => {
  test("a relative file starts at the folder", () => {
    expect(watchedPaths("/work/space/", "src/a.ts", null)).toEqual(["/work/space/src/a.ts"]);
  });

  test("an absolute or home-relative file is kept as it is", () => {
    expect(watchedPaths("/work", "/etc/a.json", "~/b.json")).toEqual(["/etc/a.json", "~/b.json"]);
  });

  test("a folder and a file on a drive join with slashes, and an absolute drive path stays", () => {
    expect(watchedPaths("C:/work", "src/a.ts", null)).toEqual(["C:/work/src/a.ts"]);
    expect(watchedPaths("C:/work", "D:\\x\\b.json", null)).toEqual(["D:\\x\\b.json"]);
  });

  test("the compared file is watched too", () => {
    expect(watchedPaths("/w", "b.json", "a.json")).toEqual(["/w/b.json", "/w/a.json"]);
  });

  test("nothing is watched without a file or a folder", () => {
    expect(watchedPaths("/w", null, null)).toBeNull();
    expect(watchedPaths(null, "a.ts", null)).toBeNull();
  });
});
