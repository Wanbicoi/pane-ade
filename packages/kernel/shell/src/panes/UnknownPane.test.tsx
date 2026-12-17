import { afterEach, describe, expect, test } from "bun:test";
import type { DoctorReport } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { UnknownPane } from "./UnknownPane.tsx";

afterEach(cleanup);

type PaneEntry = DoctorReport["panes"][number];

function entry(id: string, loaded: boolean, errors: string[]): PaneEntry {
  return { id, source: "user", slot: null, loaded, replacedBy: null, errors };
}

function mount(panes: PaneEntry[]) {
  // A partial report is enough: the placeholder reads only `panes`.
  const report = { panes } as unknown as DoctorReport;
  const trpc = fakeTrpc({ query: (path) => (path === "doctor.report" ? report : undefined) });
  const runtime = createTestRuntime([], { trpc: trpc.client });
  render(
    <ClientProvider runtime={runtime}>
      <UnknownPane type="todo" />
    </ClientProvider>,
  );
  return trpc;
}

describe("the placeholder for a pane type nothing provides", () => {
  test("names each user pane that did not load, with the reason", async () => {
    mount([
      entry("todo", false, [
        "needs pane contract 2.0, this pane-ade provides 1.0: update pane-ade",
      ]),
      entry("notes", true, []),
    ]);
    expect(
      await screen.findByText(
        "todo did not load: needs pane contract 2.0, this pane-ade provides 1.0: update pane-ade",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/notes did not load/)).toBeNull();
  });

  test("says only that no loaded pane provides the type when every user pane loaded", async () => {
    const trpc = mount([entry("notes", true, [])]);
    // The report is asked for and answered before the absence means anything.
    await waitFor(() => expect(trpc.queries.map((call) => call.path)).toEqual(["doctor.report"]));
    await act(async () => {});
    expect(screen.getByText(/No loaded pane provides this type/)).toBeTruthy();
    expect(screen.queryByText(/did not load/)).toBeNull();
  });
});
