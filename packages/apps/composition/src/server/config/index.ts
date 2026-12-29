import { isAbsolute, resolve } from "node:path";
import {
  COLOR_SCHEME_MODES,
  COLOR_SCHEMES,
  type ConfigSection,
  type PaneAdeConfig,
  PaneAdeError,
  type Theme,
} from "@pane-ade/core";
import {
  expandTilde,
  type LoadConfigOptions,
  loadConfig,
  schemaConfigSection,
  zodConfigSection,
} from "@pane-ade/core/config";
import { z } from "zod";
import { DEFAULT_BINDINGS } from "../../shared/index.ts";
import { type Composition, createComposition } from "../composition.ts";
import type { ServerPaneRegistry } from "../manifests.ts";
import { devConfigSection } from "./dev.ts";
import { filesConfigSection } from "./files.ts";
import { hostsConfigSection } from "./hosts.ts";
import { layoutConfigSection } from "./layout.ts";
import { linksConfigSection } from "./links.ts";
import { loggingConfigSection } from "./logging.ts";
import { markdownConfigSection } from "./markdown.ts";
import { userCommandsConfigSection } from "./user-commands.ts";
import { userPanesConfigSection } from "./user-panes.ts";
import { workspaceConfigSection } from "./workspace.ts";

export { readFilesMaxBytes } from "./files.ts";
export { readHosts } from "./hosts.ts";
export { readLoggingConfig } from "./logging.ts";
export { readDefaultHost, readRecentLimit } from "./workspace.ts";

const schemeSchema = z.enum(COLOR_SCHEMES, 'must be "light" or "dark"');

const themeSchema = z.strictObject({
  name: z.string("must be a string").min(1, "must not be empty").max(64).meta({
    description:
      "The theme's name, unique in the list. `defaultLight` and `defaultDark` refer to it.",
  }),
  css: z
    .string("must be a string")
    .min(1, "must not be empty")
    .max(1024, "must be at most 1024 characters")
    .meta({
      description:
        "Path to the theme's CSS file, relative to the config folder, or `built-in:<style>/<name>` for a theme pane-ade ships (e.g. `built-in:tui/rose-pine`). The CSS paints the whole UI, icons included.",
    }),
  scheme: schemeSchema.meta({
    description:
      "Whether the theme is a `light` or a `dark` one; it is only picked for that scheme.",
  }),
}) satisfies z.ZodType<Theme>;

const uiSchema = z
  .strictObject({
    themes: z.array(themeSchema).default([]).meta({
      description:
        "The themes you can use. A scheme with no theme runs headless, with no bundled styling.",
    }),
    colorScheme: z.enum(COLOR_SCHEME_MODES).default("system").meta({
      description:
        "Which scheme to show: `light`, `dark`, or `system` to follow the browser live. The shell loads one theme for the resulting scheme.",
    }),
    defaultLight: z
      .string()
      .min(1)
      .nullish()
      .transform((value) => value ?? null)
      .meta({
        description:
          "Name of the light theme to use. With none named, the first light theme in `themes` wins.",
      }),
    defaultDark: z
      .string()
      .min(1)
      .nullish()
      .transform((value) => value ?? null)
      .meta({
        description:
          "Name of the dark theme to use. With none named, the first dark theme in `themes` wins.",
      }),
  })
  .superRefine((ui, ctx) => {
    const seen = new Set<string>();
    ui.themes.forEach((theme, index) => {
      if (seen.has(theme.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["themes", index, "name"],
          message: "duplicate name",
        });
      }
      seen.add(theme.name);
    });
    for (const [key, scheme] of [
      ["defaultLight", "light"],
      ["defaultDark", "dark"],
    ] as const) {
      const name = ui[key];
      if (name !== null && !ui.themes.some((t) => t.name === name && t.scheme === scheme)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `no ${scheme} theme named "${name}"`,
        });
      }
    }
  })
  .prefault({})
  .meta({ description: "Colours and styling: which CSS themes exist and which one is shown." });

type UiConfig = z.infer<typeof uiSchema>;

const uiConfigSection: ConfigSection<UiConfig> = zodConfigSection({
  globalOnly: ["themes"],
  key: "ui",
  schema: uiSchema,
});

// @unit config.pane-sections Collect config sections declared by server manifests
// The section key is the manifest id, so a pane cannot register
// two sections and duplicate ids fail at composition time. A manifest schema
// only promises `safeParse`, so its section reports one generic message.
function paneConfigSections(server: ServerPaneRegistry): Record<string, ConfigSection> {
  const sections: Record<string, ConfigSection> = {};
  for (const manifest of server.manifests()) {
    const config = manifest.config;
    if (!config) continue;
    if (Object.hasOwn(sections, manifest.id)) {
      throw new PaneAdeError(`duplicate config section "${manifest.id}"`);
    }
    sections[manifest.id] = schemaConfigSection({
      key: manifest.id,
      schema: config,
    });
  }
  return sections;
}

/** Every config section of one boot: the kernel's own plus each pane's. The config docs generator reads their schemas. */
export function configSections(server: ServerPaneRegistry): Record<string, ConfigSection> {
  return {
    ui: uiConfigSection,
    layout: layoutConfigSection,
    links: linksConfigSection,
    markdown: markdownConfigSection,
    hosts: hostsConfigSection,
    files: filesConfigSection,
    dev: devConfigSection,
    workspace: workspaceConfigSection,
    userPanes: userPanesConfigSection,
    logging: loggingConfigSection,
    userCommands: userCommandsConfigSection,
    ...paneConfigSections(server),
  };
}

type PaneAdeConfigOptions = Omit<LoadConfigOptions, "commands" | "keymapDefaults" | "sections">;

// @unit config.load-pane-ade-config Load pane-ade configuration with the composed registries
// Resolves each ui.themes css path against the loaded pane-ade.json location. The
// composition is the boot's own value, so two stacks validate against their
// own pane-package and pane-type registries.
export function loadPaneAdeConfig(
  options: PaneAdeConfigOptions = {},
  composition: Composition = createComposition(),
): PaneAdeConfig {
  const config = loadConfig({
    commands: composition.catalog.commands,
    keymapDefaults: DEFAULT_BINDINGS,
    sections: configSections(composition.server),
    ...options,
  });
  const ui = uiConfigSection.parse(config.sections.ui) ?? uiSchema.parse(undefined);
  const configured = ui.themes.map((theme) => {
    // A built-in theme names the bundled css (`built-in:<style>/<name>`), not a file.
    if (theme.css.startsWith("built-in:")) return theme;
    const expanded = expandTilde(theme.css);
    return { ...theme, css: isAbsolute(expanded) ? expanded : resolve(config.configDir, expanded) };
  });
  config.sections.ui = {
    ...ui,
    themes: mergePaneThemes(configured, composition.themes, composition.stylesheets),
  };
  return config;
}

// @unit config.merge-pane-themes Extend or add themes from the user panes
// A pane's own stylesheet joins every theme, so the pane is styled whichever theme is
// active. A pane theme named like a configured theme (or an earlier pane's) adds its
// css to that theme only. Any other name is a theme of its own, listed after the
// configured ones, and takes the panes' stylesheets too. Pane paths are absolute.
function mergePaneThemes(
  configured: readonly Theme[],
  fromPanes: readonly Theme[],
  stylesheets: readonly string[] = [],
): (Theme & { addons: string[] })[] {
  const merged: (Theme & { addons: string[] })[] = configured.map((theme) => ({
    ...theme,
    addons: [...stylesheets],
  }));
  for (const theme of fromPanes) {
    const existing = merged.find((entry) => entry.name === theme.name);
    if (existing) existing.addons.push(theme.css);
    else merged.push({ ...theme, addons: [...stylesheets] });
  }
  return merged;
}
