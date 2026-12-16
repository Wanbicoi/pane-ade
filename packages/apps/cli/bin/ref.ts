import { resolve } from "node:path";
import { PaneAdeError } from "@pane-ade/core";
import { cssHooksPage } from "./css-hooks.ts";
import { writeSource } from "./source.ts";
import { exportThemes } from "./themes.ts";

/** The repository root when pane-ade runs from source (`packages/apps/cli/bin` is four below it). */
const REPO = resolve(import.meta.dir, "..", "..", "..", "..");

const REF_HELP = `pane-ade ref — reference material for this version

  pane-ade ref css-hooks [page]   print the theme hooks (slots, states, variables); no page prints the index
  pane-ade ref source <dir>       write this build's source (packages/, docs/) into a new or empty <dir>
  pane-ade ref themes <dir>       write the built-in themes into <dir> as css files (existing files are kept)`;

// @unit cli.ref Print or write reference material that matches the installed version
export async function runRef(topic: string | undefined, args: readonly string[]): Promise<void> {
  switch (topic) {
    case "css-hooks":
      process.stdout.write(cssHooksPage(args[0]));
      return;
    case "source": {
      const destination = args[0];
      if (!destination) throw new PaneAdeError("usage: pane-ade ref source <dir>");
      const count = await writeSource(destination, REPO);
      console.log(`wrote ${count} file(s) to ${resolve(destination)}`);
      return;
    }
    case "themes": {
      const destination = args[0];
      if (!destination) throw new PaneAdeError("usage: pane-ade ref themes <dir>");
      const { written, kept } = exportThemes(destination);
      console.log(`wrote ${written.length} theme(s) to ${resolve(destination)}`);
      if (kept.length > 0) console.log(`kept ${kept.length} existing file(s)`);
      return;
    }
    case undefined:
      console.log(REF_HELP);
      return;
    default:
      throw new PaneAdeError(`unknown ref "${topic}"\n\n${REF_HELP}`);
  }
}
