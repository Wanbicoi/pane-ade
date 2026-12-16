import type { DoctorReport } from "@pane-ade/ui";

export type DoctorLevel = "warn" | "error";

interface DoctorLine {
  label: string;
  value: string;
  level?: DoctorLevel;
}

export interface DoctorSectionModel {
  id: "attention" | "version" | "server" | "config" | "themes" | "database" | "loaded";
  title: string;
  state: "ok" | DoctorLevel;
  /** Each line with a key that stays unique when a label repeats. */
  lines: (DoctorLine & { key: string })[];
}

interface DoctorModel {
  sections: DoctorSectionModel[];
  attention: DoctorSectionModel | null;
}

const UNITS = ["B", "KB", "MB", "GB"] as const;

function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit]}`;
}

/** An ISO time as `2026-11-22 05:30:42 UTC`, the same for everyone who reads it. */
function formatTime(iso: string): string {
  return `${iso.replace("T", " ").slice(0, 19)} UTC`;
}

function worstLevel(lines: readonly DoctorLine[]): DoctorSectionModel["state"] {
  if (lines.some((line) => line.level === "error")) return "error";
  if (lines.some((line) => line.level === "warn")) return "warn";
  return "ok";
}

function section(
  id: DoctorSectionModel["id"],
  title: string,
  lines: readonly DoctorLine[],
): DoctorSectionModel {
  const seen = new Map<string, number>();
  const keyed = lines.map((line) => {
    const count = seen.get(line.label) ?? 0;
    seen.set(line.label, count + 1);
    return { ...line, key: `${line.label}#${count}` };
  });
  return { id, title, state: worstLevel(lines), lines: keyed };
}

function plainChanges(markdown: string): string {
  return markdown
    .replace(/^### (.*)$/gm, "$1")
    .replace(/^- /gm, "• ")
    .replaceAll("**", "");
}

function versionSection({ version, build, changelog, server }: DoctorReport): DoctorSectionModel {
  const lines: DoctorLine[] = [
    { label: "Version", value: version },
    ...(server.upgradedFrom === null
      ? []
      : [
          {
            label: "Upgraded",
            value: `from ${server.upgradedFrom}; every release since is below, breaking changes with the step to take`,
          },
        ]),
    {
      label: "Build",
      value:
        build === null
          ? "not a source checkout"
          : `${build.describe}${build.dirty ? " (uncommitted changes)" : ""}`,
    },
  ];
  for (const release of changelog) {
    lines.push({
      label: `${release.version} · ${release.date}`,
      value: plainChanges(release.body),
    });
  }
  if (changelog.length === 0) {
    lines.push({
      label: "Changes",
      value: "No changes recorded yet.",
    });
  }
  return section("version", "Version and changes", lines);
}

function serverSection({ server, logFile }: DoctorReport, uiOrigin: string): DoctorSectionModel {
  return section("server", "Server", [
    { label: "API", value: `http://${server.host}:${server.port}` },
    { label: "UI", value: uiOrigin },
    { label: "Process", value: `pid ${server.pid}, up since ${formatTime(server.startedAt)}` },
    {
      label: "Mode",
      value: server.safeMode ? "safe: user panes and themes are off" : "normal",
      ...(server.safeMode ? { level: "warn" as const } : {}),
    },
    { label: "Config folder", value: server.configDir },
    { label: "Log file", value: logFile },
  ]);
}

function configSection({ server, config }: DoctorReport): DoctorSectionModel {
  return section("config", "Config", [
    { label: "File", value: server.configPath ?? "none, running on defaults" },
    { label: "Local override", value: config.localExists ? config.localPath : "none" },
    { label: "Last load", value: formatTime(config.checkedAt) },
    config.error === null
      ? { label: "Status", value: "applied" }
      : {
          label: "Status",
          value: `last edit ignored, the previous config keeps running: ${config.error}`,
          level: "error",
        },
  ]);
}

function themesSection({ themes }: DoctorReport): DoctorSectionModel {
  if (themes.length === 0) {
    return section("themes", "Theme", [
      { label: "Themes", value: "none configured, the headless look applies" },
    ]);
  }
  return section(
    "themes",
    "Theme",
    themes.map((theme): DoctorLine => {
      const addons = theme.addons.length > 0 ? ` + ${theme.addons.length} pane add-on(s)` : "";
      const status = theme.active ? "active" : "idle";
      const missing = theme.exists ? "" : " (file missing)";
      const level = theme.exists ? undefined : theme.active ? "error" : "warn";
      return {
        label: `${theme.name} (${theme.scheme})`,
        value: `${status}: ${theme.css}${missing}${addons}`,
        ...(level ? { level } : {}),
      };
    }),
  );
}

function databaseSection({ server, database }: DoctorReport): DoctorSectionModel {
  const size: DoctorLine =
    database.error !== null
      ? { label: "Size", value: `unreadable: ${database.error}`, level: "error" }
      : {
          label: "Size",
          value: database.bytes === null ? "not created yet" : formatBytes(database.bytes),
        };
  return section("database", "Database", [{ label: "File", value: server.databasePath }, size]);
}

function paneLine(pane: DoctorReport["panes"][number]): DoctorLine {
  const errors = pane.errors.length > 0 ? `: ${pane.errors.join("; ")}` : "";
  if (!pane.loaded)
    return { label: pane.id, value: `user, failed to load${errors}`, level: "error" };
  const kind =
    pane.source === "user"
      ? `user${pane.slot === null ? "" : `, replaces ${pane.slot}`}`
      : `built-in${pane.replacedBy === null ? "" : `, replaced by ${pane.replacedBy}`}`;
  return {
    label: pane.id,
    value: `${kind}${errors}`,
    ...(pane.errors.length > 0 ? { level: "warn" as const } : {}),
  };
}

/** Trouble first, then user panes, then the built-ins; lower sorts earlier. */
function paneRank(line: DoctorLine, pane: DoctorReport["panes"][number]): number {
  if (line.level === "error") return 0;
  if (line.level === "warn") return 1;
  return pane.source === "user" ? 2 : 3;
}

function panesSection({ panes }: DoctorReport): DoctorSectionModel {
  // NOTE: The sort is stable, so each group keeps the server's order.
  const lines = panes
    .map((pane) => ({ pane, line: paneLine(pane) }))
    .sort((a, b) => paneRank(a.line, a.pane) - paneRank(b.line, b.pane))
    .map(({ line }) => line);
  const user = panes.filter((pane) => pane.source === "user").length;
  return section("loaded", `Loaded panes (${panes.length - user} built-in, ${user} user)`, lines);
}

export function doctorBadge(model: DoctorModel | null): {
  variant: "muted" | "success" | "warning" | "danger";
  text: string;
} {
  if (model === null) return { variant: "muted", text: "checking" };
  const { attention } = model;
  if (attention === null) return { variant: "success", text: "healthy" };
  return {
    variant: attention.state === "error" ? "danger" : "warning",
    text: `${attention.lines.length} to check`,
  };
}

// @unit client.doctor-model Turn the doctor report into sections and a list of what is wrong
// Pure, so the pane only draws it. History is not here: the log file holds it, and the
// server section says where that file is.
export function buildDoctorModel(report: DoctorReport, uiOrigin: string): DoctorModel {
  const sections = [
    versionSection(report),
    serverSection(report, uiOrigin),
    configSection(report),
    themesSection(report),
    databaseSection(report),
    panesSection(report),
  ];
  const issues = sections.flatMap((entry) =>
    entry.lines.flatMap((line) =>
      line.level === undefined
        ? []
        : [{ label: entry.title, value: `${line.label}: ${line.value}`, level: line.level }],
    ),
  );
  return {
    sections,
    attention: issues.length === 0 ? null : section("attention", "Needs attention", issues),
  };
}
