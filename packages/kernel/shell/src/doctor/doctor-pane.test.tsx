import { afterEach, describe, expect, test } from "bun:test";
import type { DoctorReport } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DoctorPane } from "./DoctorPane.tsx";

afterEach(cleanup);

const REPORT: DoctorReport = {
  version: "0.2.0",
  build: null,
  changelog: [],
  server: {
    configPath: null,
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
    localPath: "/c/l",
    localExists: false,
  },
  database: { bytes: null, error: null },
  configFiles: [],
  themes: [],
  panes: [],
  logFile: "/c/diagnostics.log",
};

function setup(query: () => DoctorReport) {
  const trpc = fakeTrpc({ query });
  const runtime = createTestRuntime([], { trpc: trpc.client });
  render(
    <ClientProvider runtime={runtime}>
      <DoctorPane />
    </ClientProvider>,
  );
  return { trpc, user: userEvent.setup() };
}

// @unit client.doctor-pane-test The doctor shows the report, why it has none, and reads again on request
describe("the doctor pane", () => {
  test("says it is reading before the report arrives", async () => {
    setup(() => REPORT);
    expect(screen.getByRole("status").textContent).toContain("Reading the report");
    // NOTE: Let the read finish inside the test, so no update lands after it.
    await screen.findByText("pane-ade 0.2.0");
  });

  test("shows the version once the report arrives", async () => {
    setup(() => REPORT);
    expect(await screen.findByText("pane-ade 0.2.0")).toBeTruthy();
  });

  test("shows why the report could not be read, inline", async () => {
    setup(() => {
      throw new Error("server is down");
    });
    expect((await screen.findByRole("alert")).textContent).toContain("server is down");
  });

  test("reads the report again when asked to refresh", async () => {
    const { trpc, user } = setup(() => REPORT);
    await screen.findByText("pane-ade 0.2.0");
    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    await waitFor(() => expect(trpc.queries.length).toBe(2));
  });
});
