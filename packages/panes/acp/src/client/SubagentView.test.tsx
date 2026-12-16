import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { ClientRuntime } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render as renderBare } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import type { AcpSubagent } from "../shared/index.ts";
import { SubagentView } from "./SubagentView.tsx";
import { subagentViewState } from "./subagent-state.ts";

let runtime: ClientRuntime;
beforeAll(() => {
  runtime = createTestRuntime([]);
});

function InClient({ children }: { children: ReactNode }) {
  return <ClientProvider runtime={runtime}>{children}</ClientProvider>;
}
const render = (ui: ReactElement) => renderBare(ui, { wrapper: InClient });

afterEach(() => {
  cleanup();
});

const subagent = (state: string): AcpSubagent => ({
  sessionId: "child-abcdef-123",
  parentSessionId: "s1",
  title: "Find callers",
  state,
  cancellable: false,
  configOptions: [],
  cwd: "/work/app",
});

function head(state: string): HTMLElement {
  const { container } = render(
    <SubagentView
      paneId="viewer"
      state={subagentViewState(subagent(state), [])}
      onCancel={() => {}}
    />,
  );
  const element = container.querySelector<HTMLElement>('[data-pane-ade-slot="acp-subagent-head"]');
  if (element === null) throw new Error("no subagent head rendered");
  return element;
}

describe("the subagent viewer's head", () => {
  test("a running subagent shows the spinning state icon before its title", () => {
    const row = head("running");
    const icon = row.querySelector('[data-pane-ade-slot="state-icon"]');
    expect(icon?.getAttribute("data-state")).toBe("working");
    expect(row.firstElementChild).toBe(icon);
    expect(row.querySelector('[data-pane-ade-slot="badge"]')).toBeNull();
  });

  test("an idle subagent shows no state icon and no badge", () => {
    const row = head("idle");
    expect(row.querySelector('[data-pane-ade-slot="state-icon"]')).toBeNull();
    expect(row.querySelector('[data-pane-ade-slot="badge"]')).toBeNull();
  });
});
