import { mkdirSync } from "node:fs";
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
  const refused = new Map<string, string>();
  const found = classifyPanes(
    discoverPanes(dir, (name, reason) => refused.set(name, reason)),
    builtins,
    selection,
  );

  console.log(`config folder: ${dir}\n`);
  console.log("built-in:");
  for (const id of builtins) {
    const by = selection.slots[id];
    const why = by === undefined ? undefined : refused.get(by);
    if (by === undefined) console.log(`  ${id}`);
    else if (why === undefined) console.log(`  ${id}   (replaced by ${by} if it loads)`);
    else console.log(`  ${id}   (${by} is refused: ${why}; the built-in stays)`);
  }
  console.log("\nuser panes:");
  if (found.length === 0 && refused.size === 0)
    console.log("  none. Create one with: pane-ade new <id> [--slot <built-in>]");
  for (const entry of found) {
    const { id, slot } = entry.descriptor;
    const note = entry.note ? `   ${entry.note}` : "";
    console.log(`  ${id}${slot ? ` (slot: ${slot})` : ""}  [${entry.state}]${note}`);
  }
  for (const [name, reason] of refused) console.log(`  ${name}  [refused]   ${reason}`);
}

// @unit cli.panes-new Scaffold a working user pane
// Also makes the config folder a git repo the first time, so the user can
// recover from a bad edit.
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
  const repo = ensureConfigRepo(dir, bunCommandRunner);
  console.log(`created ${result.dir}`);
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
