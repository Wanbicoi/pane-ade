import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleClient } from "./bundle.ts";

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("bundleClient", () => {
  test("compiles JSX against react/jsx-runtime, which a production shell also has", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bundle-jsx-"));
    dirs.push(dir);
    const entry = join(dir, "index.tsx");
    await writeFile(entry, "export const View = () => <div><b /></div>;\n");

    const result = await bundleClient(entry);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // NOTE: React's production build leaves jsxDEV undefined, so a bundle that calls it
    // fails to render ("jsxDEV is not a function") in a built shell.
    expect(result.code).not.toContain("jsxDEV");
    expect(result.code).toContain('from "react/jsx-runtime"');
  });
});
