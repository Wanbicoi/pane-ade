import { describe, expect, test } from "bun:test";
import { renderChanges } from "@pane-ade/core/changelog";
import type { DoctorReport } from "@pane-ade/ui";
import { buildDoctorModel, doctorBadge } from "./doctor-model.ts";

const HEALTHY: DoctorReport = {
  version: "0.2.0",
  build: { describe: "v0.2.0", commit: "1a2b3c4", dirty: false },
  changelog: [{ version: "0.2.0", date: "2026-11-22", body: "- first" }],
  server: {
    configPath: "/c/pane-ade.json",
    configDir: "/c",
    databasePath: "/d/pane-ade.db",
    host: "127.0.0.1",
    port: 4780,
    pid: 7,
    startedAt: "2026-11-22T05:30:42.000Z",
    safeMode: false,
    upgradedFrom: null,
  },
  config: {
    checkedAt: "2026-11-22T05:31:00.000Z",
    error: null,
    localPath: "/c/l.json",
    localExists: false,
  },
  database: { bytes: 2048, error: null },
  configFiles: [],
  themes: [],
  panes: [
    { id: "terminal", source: "builtin", slot: null, loaded: true, replacedBy: null, errors: [] },
  ],
  logFile: "/c/diagnostics.log",
};

function lines(report: DoctorReport, id: string) {
  const found = buildDoctorModel(report, "http://ui").sections.find((entry) => entry.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return found.lines;
}

const attentionOf = (report: DoctorReport) => buildDoctorModel(report, "").attention;

const MISSING_THEME = {
  name: "n",
  scheme: "dark" as const,
  css: "/n.css",
  exists: false,
  addons: [],
};

// @unit client.doctor-model-test The doctor model says what is wrong and nothing else
describe("buildDoctorModel", () => {
  test("a healthy install has nothing that needs attention", () => {
    expect(attentionOf(HEALTHY)).toBeNull();
  });

  test("a healthy install has every section ok", () => {
    const model = buildDoctorModel(HEALTHY, "http://ui");
    expect(model.sections.map((entry) => entry.state)).toEqual(Array(6).fill("ok"));
  });

  test("shows the version, the build and the newest changes", () => {
    expect(lines(HEALTHY, "version").map((line) => line.value)).toEqual([
      "0.2.0",
      "v0.2.0",
      "• first",
    ]);
  });

  test("shows changes as plain text, with no markdown marks", () => {
    const report = {
      ...HEALTHY,
      changelog: [
        {
          version: "Unreleased",
          date: "since v0.1.0",
          body: "### Features\n\n- **shell:** floating doctor pane",
        },
      ],
    };
    expect(lines(report, "version")[2]?.value).toBe("Features\n\n• shell: floating doctor pane");
  });

  test("leaves no markdown marks in what the changelog writer produces", () => {
    const body = renderChanges(["feat(a): one", "fix!: two", "refactor: three"]);
    const report = {
      ...HEALTHY,
      changelog: [{ version: "Unreleased", date: "d", body }],
    };
    expect(lines(report, "version")[2]?.value).not.toMatch(/\*\*|^#|^- /m);
  });

  test("after an upgrade, says which version ran before", () => {
    const report = { ...HEALTHY, server: { ...HEALTHY.server, upgradedFrom: "0.1.0-beta.1" } };
    expect(lines(report, "version").find((line) => line.label === "Upgraded")?.value).toStartWith(
      "from 0.1.0-beta.1",
    );
    expect(lines(HEALTHY, "version").some((line) => line.label === "Upgraded")).toBe(false);
  });

  test("shows the API address and the address the UI is served from", () => {
    const values = lines(HEALTHY, "server").map((line) => line.value);
    expect(values.slice(0, 2)).toEqual(["http://127.0.0.1:4780", "http://ui"]);
  });

  test("shows the database size in readable units", () => {
    expect(lines(HEALTHY, "database")[1]?.value).toBe("2.0 KB");
  });

  test("says a database that does not exist yet is not created", () => {
    const report = { ...HEALTHY, database: { bytes: null, error: null } };
    expect(lines(report, "database")[1]?.value).toBe("not created yet");
  });

  test("an unreadable database is an error and not 'not created yet'", () => {
    const report = { ...HEALTHY, database: { bytes: null, error: "EACCES: permission denied" } };
    expect(attentionOf(report)?.state).toBe("error");
  });

  test("an uncommitted build is plain information", () => {
    const report = { ...HEALTHY, build: { describe: "v0.2.0-dirty", commit: "x", dirty: true } };
    expect(lines(report, "version")[1]?.value).toBe("v0.2.0-dirty (uncommitted changes)");
    expect(attentionOf(report)).toBeNull();
  });

  test("says no changes are recorded when there are none", () => {
    expect(lines({ ...HEALTHY, changelog: [] }, "version")[2]?.value).toBe(
      "No changes recorded yet.",
    );
  });

  test("a rejected config edit is an error that names the cause", () => {
    const report = { ...HEALTHY, config: { ...HEALTHY.config, error: "port must be a number" } };
    expect(attentionOf(report)?.state).toBe("error");
    expect(attentionOf(report)?.lines[0]?.value).toContain("port must be a number");
  });

  test("safe mode is a warning", () => {
    const report = { ...HEALTHY, server: { ...HEALTHY.server, safeMode: true } };
    expect(attentionOf(report)?.state).toBe("warn");
  });

  test("an active theme with no file is an error", () => {
    const report = { ...HEALTHY, themes: [{ ...MISSING_THEME, active: true }] };
    expect(attentionOf(report)?.state).toBe("error");
  });

  test("an idle theme with no file is a warning", () => {
    const report = { ...HEALTHY, themes: [{ ...MISSING_THEME, active: false }] };
    expect(attentionOf(report)?.state).toBe("warn");
  });

  test("panes list trouble first, then user panes, then built-ins", () => {
    const report: DoctorReport = {
      ...HEALTHY,
      panes: [
        {
          id: "terminal",
          source: "builtin",
          slot: null,
          loaded: true,
          replacedBy: null,
          errors: [],
        },
        {
          id: "explorer",
          source: "builtin",
          slot: null,
          loaded: true,
          replacedBy: "tree",
          errors: [],
        },
        {
          id: "tree",
          source: "user",
          slot: "explorer",
          loaded: true,
          replacedBy: null,
          errors: [],
        },
        {
          id: "bad",
          source: "user",
          slot: null,
          loaded: false,
          replacedBy: null,
          errors: ["boom"],
        },
      ],
    };
    expect(lines(report, "loaded").map((line) => line.label)).toEqual([
      "bad",
      "tree",
      "terminal",
      "explorer",
    ]);
  });

  test("a pane that failed to load says why", () => {
    const report: DoctorReport = {
      ...HEALTHY,
      panes: [
        {
          id: "bad",
          source: "user",
          slot: null,
          loaded: false,
          replacedBy: null,
          errors: ["boom"],
        },
      ],
    };
    expect(lines(report, "loaded")[0]?.value).toBe("user, failed to load: boom");
  });

  test("a replaced built-in names its replacement", () => {
    const report: DoctorReport = {
      ...HEALTHY,
      panes: [
        {
          id: "explorer",
          source: "builtin",
          slot: null,
          loaded: true,
          replacedBy: "tree",
          errors: [],
        },
      ],
    };
    expect(lines(report, "loaded")[0]?.value).toBe("built-in, replaced by tree");
  });

  test("the server section says where the log file is", () => {
    const report: DoctorReport = { ...HEALTHY, logFile: "/c/diagnostics.log" };
    expect(lines(report, "server").find((line) => line.label === "Log file")?.value).toBe(
      "/c/diagnostics.log",
    );
  });

  test("a repeated label still gets a unique key", () => {
    const pane = { id: "a", source: "user" as const, slot: null, loaded: true, replacedBy: null };
    const report: DoctorReport = {
      ...HEALTHY,
      panes: [
        { ...pane, errors: ["x"] },
        { ...pane, errors: ["y"] },
      ],
    };
    const keys = lines(report, "loaded").map((line) => line.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

// @unit client.doctor-badge-test The header badge reflects the worst thing found
describe("doctorBadge", () => {
  test("says checking before there is a report", () => {
    expect(doctorBadge(null)).toEqual({ variant: "muted", text: "checking" });
  });

  test("says healthy when nothing needs attention", () => {
    expect(doctorBadge(buildDoctorModel(HEALTHY, ""))).toEqual({
      variant: "success",
      text: "healthy",
    });
  });

  test("counts what to check, in the danger tone for an error", () => {
    const report = { ...HEALTHY, config: { ...HEALTHY.config, error: "bad" } };
    expect(doctorBadge(buildDoctorModel(report, ""))).toEqual({
      variant: "danger",
      text: "1 to check",
    });
  });

  test("uses the warning tone when nothing is an error", () => {
    const report = { ...HEALTHY, server: { ...HEALTHY.server, safeMode: true } };
    expect(doctorBadge(buildDoctorModel(report, "")).variant).toBe("warning");
  });
});
