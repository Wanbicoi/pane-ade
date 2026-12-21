import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { embeddedHost } from "./embedded.ts";

const BUNDLE_DIR = join(tmpdir(), "pane-ade-bundles");

// Imports a user pane's source file. A compiled program cannot resolve a bare package whose
// entry sits in a subfolder (`"main": "./dist/index.js"`) from a file on disk: Bun's standalone
// runtime fails with "Cannot find package". Bun's bundler resolves the same imports correctly,
// so in a compiled program the file is bundled first, with the host's own modules left
// external: the embedded host answers them. From source, the file is imported as it is.
export async function importPaneFile(file: string): Promise<unknown> {
  const host = embeddedHost();
  if (!host) return await import(pathToFileURL(file).href);
  const built = await Bun.build({
    entrypoints: [file],
    target: "bun",
    format: "esm",
    external: Object.keys(host.modules),
  });
  const output = built.outputs[0];
  if (!built.success || output === undefined) {
    throw new Error(built.logs.map((log) => log.message).join("\n"));
  }
  mkdirSync(BUNDLE_DIR, { recursive: true });
  const bundle = join(BUNDLE_DIR, `${basename(file)}.${Bun.hash(file).toString(36)}.mjs`);
  await Bun.write(bundle, await output.text());
  // The query makes each load a new module, so a reloaded pane runs its new code.
  return await import(`${pathToFileURL(bundle).href}?v=${Date.now()}`);
}
