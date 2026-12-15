import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import { z } from "zod";
import { MobilePreviewPane } from "./MobilePreviewPane.tsx";

afterEach(cleanup);

const manifest: ClientManifest = {
  id: "preview",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: {
    "mobile-preview": {
      type: "mobile-preview",
      defaultConfig: {},
      configSchema: z.object({}),
      traits: { narrow: true },
    },
  },
  views: {
    "mobile-preview": {
      icon: "smartphone",
      title: () => "mobile preview",
      View: MobilePreviewPane,
    },
  },
};

const preview: Pane = {
  id: "preview",
  surfaceId: "w1",
  type: "mobile-preview",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

describe("the mobile preview", () => {
  test("shown inside the mobile view it previews, it says so instead of drawing itself again", () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "w",
          host: "local",
          icon: "folder-open",
          path: "/w",
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [preview],
      panesByWorkspace: { w1: [preview] },
      mobileViews: { w1: { history: ["preview"], index: 0 } },
    });

    render(
      <ClientProvider runtime={runtime}>
        <MobilePreviewPane pane={preview} />
      </ClientProvider>,
    );

    expect(screen.getAllByText(/cannot show it here/)).toHaveLength(1);
  });
});
