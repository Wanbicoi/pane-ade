import { describe, expect, test } from "bun:test";
import { parityFailures } from "./catalog-parity.ts";

const catalog = { zod: "^4.6.7", react: "^19.2.0" };
const dep = (over: { path?: string; name?: string; range?: string; standalone?: boolean }) => ({
  path: "pkg/package.json",
  name: "zod",
  range: "catalog:",
  standalone: false,
  ...over,
});

describe("catalog parity", () => {
  test("allows a workspace member on catalog:", () => {
    expect(parityFailures(catalog, [dep({})])).toEqual([]);
  });

  test("flags a workspace member carrying its own range", () => {
    expect(parityFailures(catalog, [dep({ range: "^4.6.7" })])).toHaveLength(1);
  });

  test("allows a standalone template carrying the catalog range", () => {
    expect(parityFailures(catalog, [dep({ range: "^4.6.7", standalone: true })])).toEqual([]);
  });

  test("flags a standalone template on catalog: or a drifted range", () => {
    expect(parityFailures(catalog, [dep({ standalone: true })])).toHaveLength(1);
    expect(parityFailures(catalog, [dep({ range: "^4.0.0", standalone: true })])).toHaveLength(1);
  });

  test("flags workspace-relative ranges in standalone templates, cataloged or not", () => {
    expect(
      parityFailures(catalog, [
        dep({ name: "mdast-util-gfm", range: "catalog:", standalone: true }),
      ]),
    ).toHaveLength(1);
    expect(
      parityFailures(catalog, [
        dep({ name: "@pane-ade/sdk", range: "workspace:*", standalone: true }),
      ]),
    ).toHaveLength(1);
  });

  test("ignores dependencies outside the catalog", () => {
    expect(parityFailures(catalog, [dep({ name: "codemirror", range: "^6.0.2" })])).toEqual([]);
  });
});
