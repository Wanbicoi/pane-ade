import { z } from "zod";

const MAX_LABEL_LENGTH = 64;
const MAX_ENTRIES = 32;

const label = z.string().min(1).max(MAX_LABEL_LENGTH);
const icon = z.string().min(1).max(MAX_LABEL_LENGTH);
const command = z.string().min(1);
const args = z.record(z.string(), z.unknown()).optional().meta({
  description:
    "Arguments passed to the command; the command decides which keys it reads and ignores the rest. `pane.new` reads `type`, `config` and `placement` (`replace`, `tab`, `split` or `float`), the pane to open and where; `pane.newTerminal` reads `argv`, `title` and `cwd`; `pane.newAcp` reads `agent`, `backend`, `cwd` and `options`, the option values the chat selects at start; `explorer.open` reads `cwd`, a folder to show in an explorer, and `reveal`.",
});

const commandEntry = z.strictObject({
  command: command.meta({
    description: "The command the button runs. One nobody registered renders disabled.",
  }),
  args,
  label: label.optional().meta({ description: "Text on the button or menu." }),
  icon: icon.optional().meta({
    description:
      "Name of a lucide icon; the theme paints it. A name the theme lacks paints a plain square.",
  }),
});

const menuItem = z.strictObject({
  command: command.meta({ description: "The command this item runs." }),
  args,
  label: label.meta({ description: "Text of the item." }),
  icon: icon.optional().meta({ description: "Name of a lucide icon shown beside the item." }),
  separatorBefore: z.boolean().default(false).meta({
    description: "Draw a divider line above this item.",
  }),
});
export type BarMenuItem = z.infer<typeof menuItem>;

const menuEntry = z.strictObject({
  menu: z.array(menuItem).min(1).max(MAX_ENTRIES).meta({
    description: "The items of the dropdown, each running a command.",
  }),
  label: label.optional().meta({ description: "Text on the dropdown button." }),
  icon: icon.optional().meta({ description: "Name of a lucide icon on the dropdown button." }),
});
export type BarMenuEntry = z.infer<typeof menuEntry>;

const widgetEntry = z.strictObject({
  widget: z.string().min(1).meta({
    description:
      "A component a pane draws in the bar, named `<pane id>.<key>` (`notes.clock`). One no pane contributes renders nothing.",
  }),
});

const entry = z.union([commandEntry, menuEntry, widgetEntry]);
export type BarEntry = z.infer<typeof entry>;

/** A bar entry that runs one command as a button. */
export function isCommandEntry(entry: BarEntry): entry is z.infer<typeof commandEntry> {
  return "command" in entry;
}

/** A bar entry that names a pane's widget. */
export function isWidgetEntry(entry: BarEntry): entry is { widget: string } {
  return "widget" in entry;
}

const region = (where: string) =>
  z
    .array(entry)
    .max(MAX_ENTRIES)
    .optional()
    .meta({
      description: `Entries on the ${where} of the bar: a command button (\`{ command }\`), a dropdown (\`{ menu }\`) or a pane's widget (\`{ widget }\`). Left out, the region is composed from the commands and widgets that publish a bar placement; given, it replaces that default, so an empty list empties the region.`,
    });

const regions = {
  left: region("left"),
  center: region("center"),
  right: region("right"),
};

/**
 * The config of the shell's bar pane type. A region left out is composed from
 * the commands that publish a `bar` placement (see `defaultBar.ts (./packages/kernel/shell/src/bar/defaultBar.ts)`). A region you give replaces its default, so
 * three empty regions seed an empty bar. The `mobile` bar has the same three
 * regions and is the row the mobile view draws; the desktop bar never shows it.
 */
export const barConfigSchema = z.strictObject({
  ...regions,
  mobile: z.strictObject(regions).optional().meta({
    description:
      "The bar of the mobile view, in the same three regions as this one. A region left out is composed from the commands and widgets that place themselves on the mobile view; given, it replaces that default.",
  }),
});
export type BarConfig = z.infer<typeof barConfigSchema>;

/**
 * NOTE: The config a dock seed gets when it carries none. The default entries are
 * composed from the command registry, so this names no pane.
 */
export const DEFAULT_BAR: BarConfig = {};
