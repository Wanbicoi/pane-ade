import { z } from "zod";

/** The server's own resolved settings, as `server.info` and the doctor report them. */
export const serverInfoSchema = z.object({
  /** The config file the server loaded, or null when it runs on defaults. */
  configPath: z.string().nullable(),
  /** The folder that config, themes and user panes resolve against. */
  configDir: z.string(),
  databasePath: z.string(),
  host: z.string(),
  port: z.number(),
  pid: z.number(),
  /** ISO time the router was built, which is when the server booted. */
  startedAt: z.string(),
  /** True when the server started without user panes (`--safe`). */
  safeMode: z.boolean(),
  /**
   * The version this one replaced, on every run until the next upgrade; null on a first install
   * or after a downgrade. The doctor's changelog lists every release since then.
   */
  upgradedFrom: z.string().nullable(),
});

export type ServerInfo = z.infer<typeof serverInfoSchema>;

/** One pane as the running server sees it. */
export const panePackageEntrySchema = z.object({
  id: z.string(),
  source: z.enum(["builtin", "user"]),
  /** The built-in a user pane stands in for, or null. */
  slot: z.string().nullable(),
  /** False when a user pane was found but failed to load. */
  loaded: z.boolean(),
  /** The user pane serving this built-in's slot, or null. */
  replacedBy: z.string().nullable(),
  /** Load and runtime problems the log recorded for this pane and not yet cleared. */
  errors: z.array(z.string()),
});

export type PanePackageEntry = z.infer<typeof panePackageEntrySchema>;

const buildSchema = z.object({
  /** The checkout's release description, such as `v0.2.0-3-g1a2b3c4-dirty`. */
  describe: z.string(),
  commit: z.string(),
  /** True when the working tree has uncommitted changes. */
  dirty: z.boolean(),
});

const changelogEntrySchema = z.object({
  version: z.string(),
  date: z.string(),
  /** The entry's markdown below its heading. */
  body: z.string(),
});

const themeSchema = z.object({
  name: z.string(),
  scheme: z.enum(["light", "dark"]),
  css: z.string(),
  /** False when the css file is missing, so the theme paints nothing. */
  exists: z.boolean(),
  /** The css files of user panes that extend this theme. */
  addons: z.array(z.string()),
  /** True when the config's default for the scheme resolves to this theme. */
  active: z.boolean(),
});

/** What only the running server process can read: its checkout and its files. */
export const doctorFactsSchema = z.object({
  /** Null when the server does not run from a source checkout. */
  build: buildSchema.nullable(),
  /** What is not released yet, then the newest releases, newest first; empty when neither can be read. */
  changelog: z.array(changelogEntrySchema),
  config: z.object({
    /** ISO time of the last load attempt of the config files. */
    checkedAt: z.string(),
    /** Why the last reload was ignored, or null when the running config is current. */
    error: z.string().nullable(),
    localPath: z.string(),
    localExists: z.boolean(),
  }),
  database: z.object({
    /** Size of the database file, or null when it does not exist yet. */
    bytes: z.number().nullable(),
    /** Why the file could not be read, or null; a missing file is not an error. */
    error: z.string().nullable(),
  }),
  themes: z.array(themeSchema),
  /** The log file of the server and every pane, where what went wrong is written. */
  logFile: z.string(),
});

export type DoctorFacts = z.infer<typeof doctorFactsSchema>;

/** Everything `doctor.report` returns: the version, the server's settings, every pane, the facts. */
export const doctorReportSchema = z.object({
  version: z.string(),
  server: serverInfoSchema,
  panes: z.array(panePackageEntrySchema),
  ...doctorFactsSchema.shape,
});

export type DoctorReport = z.infer<typeof doctorReportSchema>;
