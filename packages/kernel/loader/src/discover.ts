import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type Theme, themeSchema } from "@pane-ade/core";
import {
  type ContractVersion,
  contractProblem,
  errorMessage,
  parseContractVersion,
} from "@pane-ade/sdk";
import { z } from "zod";
import { paneLog } from "./pane-log.ts";

export interface PaneDescriptor {
  dir: string;
  id: string;
  version: string;
  slot: string | null;
  contract: ContractVersion;
  capabilities: readonly string[];
  /** The pane's own stylesheet, added to every theme; undefined when it has none. */
  css: string | undefined;
  /** Themes the pane adds, or extends by name with css for that theme only. */
  themes: readonly Theme[];
  provides: readonly string[];
  requires: readonly string[];
  shared: string;
  server: string | null;
  client: string | null;
}

const adeField = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/, "id must be lowercase letters, digits and dashes"),
    slot: z.string().optional(),
    /** Free-form capability labels the pane declares for disclosure. Not enforced. */
    capabilities: z.array(z.string()).optional(),
    /** Styles the pane's own slots in every theme. */
    css: z.string().optional(),
    themes: z.array(themeSchema).optional(),
    provides: z.array(z.string()).optional(),
    requires: z.array(z.string()).optional(),
    optional: z.array(z.string()).optional(),
    contract: z
      .unknown()
      .transform((value, context) => {
        const version = typeof value === "string" ? parseContractVersion(value) : null;
        if (version === null) {
          context.addIssue({ code: "custom", message: 'must be "major.minor", for example "1.0"' });
          return z.NEVER;
        }
        return version;
      })
      .meta({
        description:
          'The pane contract the pane was built against, "major.minor". pane-ade loads it when the major is the same and its own minor is at least this one. Bump minor for a change that only adds, major for one that removes or changes.',
      }),
    shared: z.string().optional(),
    server: z.string().optional(),
    client: z.string().optional(),
  })
  .strict();

const packageJson = z.object({
  version: z.string().optional(),
  "pane-ade": adeField,
});

const DEFAULTS = {
  shared: "./src/shared/index.ts",
  server: "./src/server/index.ts",
  client: "./src/client/index.tsx",
};

export function panesDir(configDir: string): string {
  return join(configDir, "user-panes");
}

// @unit loader.read-descriptor Validate one pane folder and describe it
// Returns the descriptor, or the reason the folder is not a loadable
// pane. A pane's css, when it names one, must exist. Discovery and the
// marketplace install share these rules.
export function readDescriptor(dir: string): PaneDescriptor | string {
  const file = join(dir, "package.json");
  if (!existsSync(file)) return "missing package.json";
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return `package.json is not valid JSON: ${errorMessage(error)}`;
  }
  const parsed = packageJson.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join(".") || "package.json";
    return `invalid "pane-ade" manifest at ${where}: ${issue?.message ?? "unknown problem"}`;
  }
  const { "pane-ade": paneAde, version } = parsed.data;
  const refused = contractProblem(paneAde.contract);
  if (refused !== null) return refused;
  const themes: Theme[] = [];
  for (const theme of paneAde.themes ?? []) {
    themes.push({ ...theme, css: resolve(dir, theme.css) });
  }
  const css = paneAde.css === undefined ? undefined : resolve(dir, paneAde.css);
  if (css !== undefined && !existsSync(css)) return `css not found: ${paneAde.css}`;
  const shared = resolve(dir, paneAde.shared ?? DEFAULTS.shared);
  if (!existsSync(shared)) return `shared entry not found: ${paneAde.shared ?? DEFAULTS.shared}`;
  const optional = (declared: string | undefined, fallback: string): string | null | string => {
    const target = resolve(dir, declared ?? fallback);
    if (existsSync(target)) return target;
    return declared === undefined ? null : `entry not found: ${declared}`;
  };
  const server = optional(paneAde.server, DEFAULTS.server);
  const client = optional(paneAde.client, DEFAULTS.client);
  for (const entry of [server, client]) {
    if (entry?.startsWith("entry not found")) return entry;
  }
  return {
    dir,
    id: paneAde.id,
    version: version ?? "0.0.0",
    slot: paneAde.slot ?? null,
    contract: paneAde.contract,
    capabilities: paneAde.capabilities ?? [],
    css,
    themes,
    provides: paneAde.provides ?? [],
    requires: paneAde.requires ?? [],
    shared,
    server,
    client,
  };
}

/** NOTE: True for a folder or a symlink that resolves to one; a `Dirent` is false for the symlink. */
function isDirectory(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

/** Reports a folder that discovery skipped: its name and the reason. */
type SkippedPane = (name: string, reason: string) => void;

const logSkipped: SkippedPane = (name, reason) => paneLog(name).error(`skipped: ${reason}`);

// @unit loader.discover Find the pane folders in the config directory
// Every subfolder, or symlink to a folder, with a `package.json` is a
// candidate. A symlink that does not resolve is ignored. A folder that
// fails validation is skipped and reported to `onSkipped` (the log by default), so one
// broken pane never blocks the others or the app.
export function discoverPanes(
  configDir: string,
  onSkipped: SkippedPane = logSkipped,
): PaneDescriptor[] {
  const root = panesDir(configDir);
  if (!existsSync(root)) return [];
  const found: PaneDescriptor[] = [];
  const ids = new Map<string, string>();
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const dir = join(root, entry.name);
    if (!isDirectory(dir)) continue;
    const result = readDescriptor(dir);
    if (typeof result === "string") {
      onSkipped(basename(dir), result);
      continue;
    }
    const clash = ids.get(result.id);
    if (clash !== undefined) {
      onSkipped(result.id, `id also used by ${clash}`);
      continue;
    }
    ids.set(result.id, dir);
    found.push(result);
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}
