import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { contractPurityErrors, isInsideDirectory } from "./contract-purity.ts";

const roots: string[] = [];

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pane-ade-contract-"));
  roots.push(root);
  for (const [path, source] of Object.entries(files)) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, source);
  }
  return root;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("isInsideDirectory", () => {
  test("treats the directory itself and its children as inside", () => {
    expect(isInsideDirectory("/w/contract", "/w/contract")).toBe(true);
    expect(isInsideDirectory("/w/contract", "/w/contract/wire.ts")).toBe(true);
    expect(isInsideDirectory("/w/contract", "/w/contract/nested/deep.ts")).toBe(true);
  });

  test("rejects a sibling folder whose name shares a prefix", () => {
    expect(isInsideDirectory("/w/contract", "/w/contract-utils/helper.ts")).toBe(false);
    expect(isInsideDirectory("/w/contract", "/w/contract2")).toBe(false);
  });

  test("rejects the parent, a traversal, and unrelated paths", () => {
    expect(isInsideDirectory("/w/contract", "/w")).toBe(false);
    expect(isInsideDirectory("/w/contract", "/w/contract/../other.ts")).toBe(false);
    expect(isInsideDirectory("/w/contract", "/etc/passwd")).toBe(false);
  });
});

describe("contractPurityErrors", () => {
  test("rejects a relative import into a sibling folder sharing a prefix", async () => {
    const root = await fixture({
      "shared/contract/index.ts": 'export { helper } from "../contract-utils/helper.ts";\n',
      "shared/contract-utils/helper.ts": "export const helper = 1;\n",
    });
    const errors = contractPurityErrors("demo", join(root, "shared", "contract"));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("leaves the contract folder");
  });

  test("rejects a relative import that climbs out of the folder", async () => {
    const root = await fixture({
      "shared/contract/index.ts": 'export { shared } from "../shared-helper.ts";\n',
      "shared/shared-helper.ts": "export const shared = 1;\n",
    });
    const errors = contractPurityErrors("demo", join(root, "shared", "contract"));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("leaves the contract folder");
  });

  test("accepts imports from the folder, zod, the SDK and another contract", async () => {
    const root = await fixture({
      "shared/contract/index.ts": [
        'export * from "./wire.ts";',
        'import { z } from "zod";',
        'import type { PaneId } from "@pane-ade/sdk";',
        'import type { TerminalContract } from "@pane-ade/contracts/terminal";',
      ].join("\n"),
      "shared/contract/wire.ts": "export const version = 1;\n",
    });
    expect(contractPurityErrors("demo", join(root, "shared", "contract"))).toEqual([]);
  });

  test("rejects a package a contract may not import", async () => {
    const root = await fixture({
      "shared/contract/index.ts": 'import { readFileSync } from "node:fs";\n',
    });
    const errors = contractPurityErrors("demo", join(root, "shared", "contract"));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("a contract may import only zod");
  });
});
