import { describe, expect, test } from "bun:test";
import { resolveCatalogRefs } from "./binary-plugins.ts";

// @unit build.resolve-catalog-refs-test A copied manifest carries real versions, not `catalog:`
describe("resolveCatalogRefs", () => {
  test("replaces each catalog range with the root catalog version and keeps the rest", () => {
    const resolved = resolveCatalogRefs(
      {
        name: "@pane-ade/sdk",
        dependencies: { zod: "catalog:", kysely: "catalog:", "left-pad": "^1.3.0" },
        devDependencies: { "@types/bun": "catalog:" },
      },
      { zod: "^4.6.7", kysely: "^0.28.7", "@types/bun": "^1.3.0" },
    );
    expect(resolved).toEqual({
      name: "@pane-ade/sdk",
      dependencies: { zod: "^4.6.7", kysely: "^0.28.7", "left-pad": "^1.3.0" },
      devDependencies: { "@types/bun": "^1.3.0" },
    });
  });

  test("fails loudly when a catalog range has no catalog entry", () => {
    expect(() => resolveCatalogRefs({ dependencies: { zod: "catalog:" } }, {})).toThrow(
      /zod is "catalog:"/,
    );
  });
});
