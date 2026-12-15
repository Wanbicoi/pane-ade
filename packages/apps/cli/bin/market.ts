import { builtinPaneIds } from "@pane-ade/composition";
import { errorMessage, PaneAdeError } from "@pane-ade/core";
import { readRawConfig } from "@pane-ade/core/config";
import {
  type Detection,
  fetchIndex,
  type IndexEntry,
  installPane,
  listInstalled,
  type Preview,
  previewPane,
  removePanePackage,
  searchIndex,
  type UpdateDiff,
  updatePanePackage,
} from "@pane-ade/loader";
import { bunCommandRunner } from "@pane-ade/sdk/server";

interface MarketOptions {
  config?: string;
  index?: string;
  yes: boolean;
}

const MAX_SHOWN = 8;

function indexSource(options: MarketOptions): string {
  const source = options.index ?? process.env.PANE_ADE_MARKET_INDEX;
  if (!source) {
    throw new PaneAdeError(
      "no marketplace index: pass --index <git-url-or-path> or set PANE_ADE_MARKET_INDEX",
    );
  }
  return source;
}

function findEntry(configDir: string, options: MarketOptions, id: string): IndexEntry {
  const entry = fetchIndex(configDir, indexSource(options), bunCommandRunner).userPanes.find(
    (item) => item.id === id,
  );
  if (!entry) throw new PaneAdeError(`"${id}" is not in the marketplace index`);
  return entry;
}

function printDetections(title: string, detections: readonly Detection[]): void {
  if (detections.length === 0) return;
  console.log(`${title}:`);
  for (const item of detections.slice(0, MAX_SHOWN)) {
    console.log(`  [${item.kind}] ${item.file}:${item.line}  ${item.text}`);
  }
  if (detections.length > MAX_SHOWN) console.log(`  ... and ${detections.length - MAX_SHOWN} more`);
}

/*
 * NOTE: The disclosure is what the user (and their agent) reads before anything is
 * installed. Descriptions and capability labels come from the publisher, so they
 * are printed as data and never acted on.
 */
function printPreview(preview: Preview): void {
  console.log(
    `${preview.id} ${preview.version}  (${preview.repo}${preview.ref ? `#${preview.ref}` : ""})`,
  );
  console.log(`commit: ${preview.commit}`);
  console.log(
    preview.slot ? `replaces the built-in "${preview.slot}" when selected` : "adds a new pane",
  );
  console.log(
    `declared capabilities: ${preview.capabilities.length > 0 ? preview.capabilities.join(", ") : "none declared"}`,
  );
  console.log(`files: ${preview.files.length}, ${preview.totalBytes} bytes`);
  printDetections("detected in the source (a scan, not a proof)", preview.detected);
  if (preview.detected.length === 0) console.log("detected in the source: nothing flagged");
  console.log(
    "\nThis code runs with your permissions. Capabilities are disclosed, not enforced.\nRead the source before you enable it.",
  );
}

function printDiff(diff: UpdateDiff): void {
  console.log(`\nchanges since ${diff.fromCommit.slice(0, 10)} -> ${diff.toCommit.slice(0, 10)}:`);
  if (diff.capabilitiesAdded.length > 0) {
    console.log(`  capabilities added: ${diff.capabilitiesAdded.join(", ")}`);
  }
  if (diff.capabilitiesRemoved.length > 0) {
    console.log(`  capabilities removed: ${diff.capabilitiesRemoved.join(", ")}`);
  }
  printDetections("  newly detected", diff.detectedAdded);
  if (diff.detectedRemoved.length > 0)
    console.log(`  no longer detected: ${diff.detectedRemoved.length}`);
}

function confirmFor(options: MarketOptions, question: string): () => boolean {
  return () => {
    if (options.yes) return true;
    if (!process.stdin.isTTY) {
      console.log("not a terminal and --yes was not given; nothing installed");
      return false;
    }
    return /^y(es)?$/i.test((prompt(`\n${question} [y/N]`) ?? "").trim());
  };
}

// @unit cli.market Run an `pane-ade market` subcommand
// Search, inspect, install, update and remove panes from a git-repo
// marketplace index. Install and update print the disclosure and ask first.
export async function runMarket(
  sub: string | undefined,
  argument: string | undefined,
  options: MarketOptions,
): Promise<void> {
  const configDir = readRawConfig({ path: options.config }).dir;
  try {
    switch (sub) {
      case "search": {
        const results = searchIndex(
          fetchIndex(configDir, indexSource(options), bunCommandRunner),
          argument ?? "",
        );
        if (results.length === 0) console.log("no matches");
        for (const entry of results) {
          console.log(`${entry.id}${entry.slot ? ` (slot: ${entry.slot})` : ""}  ${entry.name}`);
          console.log(`  ${entry.description}`);
        }
        return;
      }
      case "info": {
        if (!argument) throw new PaneAdeError("usage: pane-ade market info <id>");
        const entry = findEntry(configDir, options, argument);
        console.log(`listing: ${entry.name}\n  ${entry.description}\n`);
        printPreview(previewPane(configDir, entry, builtinPaneIds(), bunCommandRunner));
        return;
      }
      case "install": {
        if (!argument) throw new PaneAdeError("usage: pane-ade market install <id> [--yes]");
        const entry = findEntry(configDir, options, argument);
        const ask = confirmFor(options, `Install ${entry.id}?`);
        const result = await installPane({
          configDir,
          entry,
          builtinIds: builtinPaneIds(),
          runner: bunCommandRunner,
          confirm: (preview) => {
            printPreview(preview);
            return ask();
          },
        });
        if (!result.installed) {
          console.log("not installed");
          return;
        }
        console.log(`\ninstalled ${entry.id} to ${result.dir}`);
        if (entry.slot) {
          console.log(
            `To use it, add to your config:\n  "userPanes": { "slots": { "${entry.slot}": "${entry.id}" } }`,
          );
        }
        console.log("Restart pane-ade to load it.");
        return;
      }
      case "update": {
        if (!argument) throw new PaneAdeError("usage: pane-ade market update <id> [--yes]");
        const ask = confirmFor(options, `Update ${argument}?`);
        const result = await updatePanePackage({
          configDir,
          id: argument,
          builtinIds: builtinPaneIds(),
          runner: bunCommandRunner,
          confirm: (preview, diff) => {
            printPreview(preview);
            printDiff(diff);
            return ask();
          },
        });
        console.log(
          result.updated
            ? `updated ${argument}. Restart pane-ade to load it.`
            : result.reason === "up-to-date"
              ? `${argument} is up to date`
              : "not updated",
        );
        return;
      }
      case "remove": {
        if (!argument) throw new PaneAdeError("usage: pane-ade market remove <id>");
        removePanePackage(configDir, argument);
        console.log(`removed ${argument} (its data folder, if any, was left in place)`);
        return;
      }
      case "list": {
        const installed = listInstalled(configDir);
        if (installed.length === 0) console.log("nothing installed from the marketplace");
        for (const item of installed) {
          console.log(
            `${item.id}  ${item.commit.slice(0, 10)}  ${item.repo}${item.ref ? `#${item.ref}` : ""}`,
          );
        }
        return;
      }
      default:
        throw new PaneAdeError(
          "usage: pane-ade market <search|info|install|update|remove|list> [argument]",
        );
    }
  } catch (error) {
    if (error instanceof PaneAdeError) throw error;
    throw new PaneAdeError(errorMessage(error));
  }
}
