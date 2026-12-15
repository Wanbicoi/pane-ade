import { afterEach, describe, expect, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import { WorkspacesPane } from "./WorkspacesPane.tsx";

afterEach(cleanup);

const NOW = 1_700_000_000_000;

function workspace(id: string, host: string, path: string) {
  return { id, name: id, host, path, icon: "folder-open", createdAt: NOW, updatedAt: NOW };
}

function mount(workspaces: ReturnType<typeof workspace>[]) {
  const runtime = createTestRuntime([], { trpc: fakeTrpc().client });
  seedClientState({ workspaces, activeWorkspaceId: workspaces[0]?.id ?? null });
  render(
    <ClientProvider runtime={runtime}>
      <WorkspacesPane />
    </ClientProvider>,
  );
}

describe("the workspaces list", () => {
  test("shows a workspace on this machine by its path alone", () => {
    mount([workspace("w1", "local", "/home/me/app")]);
    expect(screen.getByText("/home/me/app")).toBeTruthy();
  });

  test("shows a workspace on another host with the host in front of its path", () => {
    mount([workspace("w1", "local", "/srv/app"), workspace("w2", "troy", "/srv/app")]);
    // The same folder name on two hosts is two workspaces, and the list tells them apart.
    expect(screen.getByText("/srv/app")).toBeTruthy();
    expect(screen.getByText("troy:/srv/app")).toBeTruthy();
  });

  test("the full place is also the tooltip of the path", () => {
    mount([workspace("w2", "troy", "/home/troy/simplemdg")]);
    expect(screen.getByText("troy:/home/troy/simplemdg").getAttribute("title")).toBe(
      "troy:/home/troy/simplemdg",
    );
  });
});
