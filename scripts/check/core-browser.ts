#!/usr/bin/env bun
import { rm } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const ENTRY = join(ROOT, ".core-browser-probe.ts");
const PROBE = `import { PaneAdeError, emptyPaneDefinition, newId } from "@pane-ade/core";

void PaneAdeError;
void emptyPaneDefinition;
void newId;
`;

const pulledBuiltins: string[] = [];

await Bun.write(ENTRY, PROBE);
try {
  const result = await Bun.build({
    entrypoints: [ENTRY],
    target: "browser",
    treeShaking: false,
    plugins: [
      {
        name: "no-node-builtins",
        setup(build) {
          build.onResolve({ filter: /^(node|bun):/ }, (args) => {
            pulledBuiltins.push(`${args.path} (imported from ${args.importer})`);
            throw new Error(`@pane-ade/core root pulled ${args.path}`);
          });
        },
      },
    ],
  });

  const processRefs: string[] = [];
  for (const artifact of result.outputs) {
    if (!artifact.path.endsWith(".js")) continue;
    const text = await artifact.text();
    if (/\bprocess\./.test(text)) processRefs.push(artifact.path);
  }

  if (!result.success) {
    for (const log of result.logs) console.error(log);
  }
  if (!result.success || pulledBuiltins.length > 0 || processRefs.length > 0) {
    for (const builtin of pulledBuiltins) {
      console.error(`[core-browser] root entry pulls ${builtin}`);
    }
    for (const artifact of processRefs) {
      console.error(`[core-browser] root entry references process.* in ${artifact}`);
    }
    if (pulledBuiltins.length === 0 && processRefs.length === 0) {
      console.error("[core-browser] the browser probe failed to build");
    }
    process.exit(1);
  }
} finally {
  await rm(ENTRY, { force: true });
}

console.log("[core-browser] @pane-ade/core root builds for the browser");
