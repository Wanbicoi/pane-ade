import { afterEach, describe, expect, test } from "bun:test";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LayoutErrorBanner } from "./LayoutErrorBanner.tsx";

afterEach(cleanup);

const ERROR = {
  surfaceId: "w1",
  message: "layout for workspace w1 is unreadable: bad json; reset the layout to recover",
};

function setup() {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([], { trpc: trpc.client });
  render(
    <ClientProvider runtime={runtime}>
      <LayoutErrorBanner error={ERROR} />
    </ClientProvider>,
  );
  return { trpc, user: userEvent.setup() };
}

describe("the layout error banner", () => {
  test("names the workspace and the recovery", () => {
    setup();

    expect(screen.getByRole("alert").textContent).toContain("workspace w1 is unreadable");
    expect(screen.getByRole("button", { name: "Reset layout" })).toBeDefined();
  });

  test("asks the server to reset that workspace's layout", async () => {
    const { trpc, user } = setup();

    await user.click(screen.getByRole("button", { name: "Reset layout" }));

    expect(trpc.sent).toEqual([{ path: "layout.reset", input: { workspaceId: "w1" } }]);
  });
});
