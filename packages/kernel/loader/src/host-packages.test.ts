import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { hostPackageEntry } from "./host-packages.ts";

describe("host package manifests", () => {
  test("resolves an exported subpath", () => {
    expect(hostPackageEntry("@pane-ade/core/errors")).toEndWith(join("core", "src", "errors.ts"));
  });

  test("resolves the package root through its main entry", () => {
    expect(hostPackageEntry("@pane-ade/core")).toEndWith(join("core", "src", "index.ts"));
  });

  test("refuses a subpath the manifest does not export", () => {
    expect(() => hostPackageEntry("@pane-ade/core/nope")).toThrow("is not exported");
  });
});
