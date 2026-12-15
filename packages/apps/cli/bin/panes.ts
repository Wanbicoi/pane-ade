import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { builtinPaneIds } from "@pane-ade/composition";
import {
  conformanceSuite,
  conformanceSuiteIds,
  parseUserPanesConfig,
} from "@pane-ade/composition/server";
import { PaneAdeError } from "@pane-ade/core";
import { readRawConfig } from "@pane-ade/core/config";
import {
  classifyPanes,
  discoverPanes,
  ensureConfigRepo,
  linkHostPackages,
  scaffoldPane,
  writeAgentGuide,
} from "@pane-ade/loader";
import { bunCommandRunner, remoteService, runConformance } from "@pane-ade/sdk/server";
import { loadPanes } from "@pane-ade/server";

interface Common {
  config?: string;
}

function location(options: Common) {
  const found = readRawConfig({ path: options.config });
  return { dir: found.dir, raw: found.raw, path: found.path };
}

// @unit cli.panes-list List built-in and user panes and which ones are active
export function listPanePackages(options: Common): void {
  const { dir, raw } = location(options);
  const builtins = builtinPaneIds();
  const selection = parseUserPanesConfig(raw.userPanes ?? {}) ?? { slots: {}, disabled: [] };
  // NOTE: A pane that fails discovery is logged as it is found, so it prints above this list.
  const found = classifyPanes(discoverPanes(dir), builtins, selection);

  console.log(`config folder: ${dir}\n`);
  console.log("built-in:");
  for (const id of builtins) {
    const by = selection.slots[id];
    console.log(`  ${id}${by ? `   (replaced by ${by} if it loads)` : ""}`);
  }
  console.log("\nuser panes:");
  if (found.length === 0)
    console.log("  none. Create one with: pane-ade new <id> [--slot <built-in>]");
  for (const entry of found) {
    const { id, slot } = entry.descriptor;
    const note = entry.note ? `   ${entry.note}` : "";
    console.log(`  ${id}${slot ? ` (slot: ${slot})` : ""}  [${entry.state}]${note}`);
  }
}

// @unit cli.panes-new Scaffold a working user pane
// Also writes the agent guide and makes the config folder a git repo
// the first time, so the user can recover from a bad edit.
export function newPanePackage(id: string, options: Common & { slot?: string }): void {
  const { dir } = location(options);
  if (options.slot && !builtinPaneIds().includes(options.slot)) {
    throw new PaneAdeError(
      `"${options.slot}" is not a built-in pane (${builtinPaneIds().join(", ")})`,
    );
  }
  mkdirSync(dir, { recursive: true });
  const result = scaffoldPane({ configDir: dir, id, slot: options.slot });
  linkHostPackages(dir);
  const guide = writeAgentGuide(dir);
  const repo = ensureConfigRepo(dir, bunCommandRunner);
  console.log(`created ${result.dir}`);
  if (guide) console.log(`wrote ${join(dir, "AGENTS.md")} (guide for agents)`);
  if (repo === "created") console.log(`initialized a git repository in ${dir}`);
  if (repo === "unavailable")
    console.log("git is not available; consider version-controlling the folder");
  if (options.slot) {
    console.log(
      `\nTo use it, add to your config:\n  "userPanes": { "slots": { "${options.slot}": "${id}" } }`,
    );
  } else {
    console.log("\nRestart pane-ade to load it.");
  }
}

function builtinSource(id: string): string | null {
  const root = resolve(dirname(Bun.fileURLToPath(import.meta.url)), "..", "..", "..", "panes", id);
  return existsSync(join(root, "package.json")) ? root : null;
}

// @unit cli.panes-eject Copy a built-in pane's source into the config folder as a reference
// Built-ins run in-process on tRPC, so their source cannot load as a
// user pane unchanged. The copy goes to \`reference/<id>/\`, which is not
// scanned as a pane, for an agent to read while writing a replacement with
// \`pane-ade new <id> --slot <id>\`.
export function ejectPane(id: string, options: Common): void {
  if (!builtinPaneIds().includes(id)) {
    throw new PaneAdeError(`"${id}" is not a built-in pane (${builtinPaneIds().join(", ")})`);
  }
  const source = builtinSource(id);
  if (!source) throw new PaneAdeError("built-in sources are not available in this installation");
  const { dir } = location(options);
  const target = join(dir, "reference", id);
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    filter: (path) => !path.includes("node_modules"),
  });
  writeAgentGuide(dir);
  console.log(`copied the built-in "${id}" source to ${target}`);
  console.log(
    `It is a reference, not a loadable pane (built-ins use in-process services).\nWrite a replacement with: pane-ade new ${id}-custom --slot ${id}`,
  );
}

// @unit cli.check-contract Run a built-in contract's conformance suite against a user pane
// Starts the pane's child process and calls its provider through the
// same endpoint other panes use, so a pass means a dependent would work.
export async function checkContract(panePackageId: string, options: Common): Promise<void> {
  const runtime = await loadPanes({ path: options.config });
  try {
    const pane = runtime.host.pane(panePackageId);
    if (!pane?.server) {
      throw new PaneAdeError(
        `no loaded pane "${panePackageId}" with a server entry (see \`diagnostics.log\` in the config folder and \`pane-ade user-panes\`)`,
      );
    }
    const { provides } = pane.descriptor;
    if (provides.length === 0) {
      throw new PaneAdeError(
        `"${panePackageId}" declares no \`provides\` in its package.json "pane-ade" block`,
      );
    }
    let failed = false;
    for (const serviceId of provides) {
      const suite = conformanceSuite(serviceId);
      if (!suite) {
        console.log(
          `${serviceId}: no conformance suite (built-ins with one: ${conformanceSuiteIds().join(", ") || "none"})`,
        );
        failed = true;
        continue;
      }
      console.log(`${serviceId}:`);
      const service = remoteService(suite.contract, pane.server.serviceEndpoint(serviceId));
      for (const result of await runConformance(suite, service)) {
        console.log(`  ${result.ok ? "ok  " : "FAIL"} ${result.name}`);
        if (!result.ok) {
          failed = true;
          console.log(`       ${result.error}`);
        }
      }
    }
    if (failed) process.exitCode = 1;
  } finally {
    await runtime.dispose();
  }
}
