import { type ConfigSection, type LinksConfig, linksConfigSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";

const LINKED_PANES = ["terminal", "editor"];

/*
 * The links a config gets when it has no `links` section. Nothing here is
 * built into the link model: these are ordinary patterns, and a `links.patterns`
 * list of your own replaces them. Order matters, an earlier pattern wins an overlap.
 *
 * The file pattern wants a path that starts with `./`, `../`, `~/` or `/`, a drive
 * path (`C:\a.ts` or `C:/a.ts`), a slash path whose last segment has an extension
 * (`src/a.ts`), or a `name.ext:line` reference, optionally followed by `:line:col`,
 * and does not end in punctuation. Prose such as `9:59` or `back/forth` is not a path.
 * A backslash before a name is not a separator, so `src\a.ts` links nothing.
 */
const DEFAULT_LINKS = {
  patterns: [
    // A markdown link underlines the whole token and opens the URL in group 1.
    {
      pattern: String.raw`\[[^\]]*\]\((https?://[^\s)]+)\)`,
      command: "web.openExternal",
      args: { url: "$text" },
    },
    {
      pattern: String.raw`https?://[^\s<>"'\x60]+(?<![.,;:!?)\]}'"])`,
      command: "web.openExternal",
      args: { url: "$text" },
    },
    {
      pattern: String.raw`(?<![\w./:@~\\-])(?:[A-Za-z]:[\\/](?:[\w.@+-]+[\\/])*[\w@+-][\w.@+-]*\.[A-Za-z]\w*|(?:\.{1,2}|~)(?:/[\w.@+-]+)+|(?:/[\w.@+-]+){2,}|(?:[\w.@+-]+/)+[\w@+-][\w.@+-]*\.[A-Za-z]\w*|[\w@+-][\w.@+-]*\.[A-Za-z]\w*(?=:\d))(?::\d+){0,2}(?<![.,;:])`,
      command: "editor.openLink",
      args: { text: "$text" },
      placement: "tab" as const,
    },
  ].map((entry) => ({ ...entry, panes: LINKED_PANES })),
};

// @unit config.parse-links Validate the links config section
// `patterns` lists regular expressions to link in chosen pane types. Each
// runs a command with the matched text: open a URL, open a path, or search.
// Every link opens on Ctrl/Cmd-click. The schema lives in core because the
// browser reads the same section.
export const linksConfigSection: ConfigSection<LinksConfig> = zodConfigSection({
  key: "links",
  schema: linksConfigSchema.prefault(DEFAULT_LINKS),
});
