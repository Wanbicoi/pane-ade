import type { CssHooksScenario } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { WebPane } from "./WebPane.tsx";

const NOW = 1_700_000_000_000;

function pane(config: unknown): Pane {
  return {
    id: "web1",
    surfaceId: "w1",
    type: "web",
    config,
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export const webCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "web",
    title: "No URL",
    render: () => <WebPane pane={pane({})} />,
  },
  {
    kind: "pane",
    name: "web",
    title: "Page loaded",
    about:
      "The page sits in a sandboxed iframe. Reload and open-in-browser buttons appear once a URL is set; " +
      "`web-hint` explains sites that refuse embedding.",
    render: () => <WebPane pane={pane({ url: "https://example.com" })} />,
  },
];
