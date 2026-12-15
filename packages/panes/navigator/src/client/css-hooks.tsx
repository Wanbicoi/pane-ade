import type { Pane } from "@pane-ade/sdk";
import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { seedStore } from "@pane-ade/ui";
import type { Place, Stop } from "../shared/index.ts";
import { NavigatorPane } from "./NavigatorPane.tsx";
import { useNavigator } from "./state.ts";
import { emptyTrail, trailOf } from "./trail.ts";

const PANE = {
  id: "n1",
  surfaceId: "w1",
  type: "navigator",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
} satisfies Pane;

function stop(id: string, parentId: string | null, at: number, label: string): Stop {
  const place: Place = {
    paneType: label.includes(":") ? "editor" : "explorer",
    paneId: "p1",
    workspaceId: "w1",
    config: {},
    view: null,
    label,
  };
  return { id, parentId, at, visitedChild: null, anchor: null, place };
}

const BRANCHED = [
  stop("s1", null, 1, "explorer"),
  stop("s2", "s1", 2, "EditorPane.tsx:204"),
  stop("s3", "s2", 3, "state.ts:42"),
  stop("s4", "s2", 4, "explorer · view.ts"),
  stop("s5", "s4", 5, "restored-line.ts:12"),
];

const seed =
  (stops: readonly Stop[], current: string | null, unavailable: Record<string, true> = {}) =>
  () =>
    seedStore(useNavigator, {
      trail: stops.length === 0 ? emptyTrail() : trailOf(stops, current),
      unavailable,
    });

const render = () => <NavigatorPane pane={PANE} />;

export const navigatorCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "navigator",
    title: "No history yet",
    about: "Nothing has been visited, so there is no graph to draw.",
    seed: seed([], null),
    render,
  },
  {
    kind: "pane",
    name: "navigator",
    title: "A branching history",
    about:
      "Each stop is a `navigator-row` with a `navigator-node` dot in the lane of its branch, joined to " +
      "the stop it came from by a `navigator-edge`. Style the edge with a dashed stroke for the dotted " +
      'git look. `data-state="current"` marks where the user is, on the row, its dot and its edge. ' +
      "A fork is where a lane splits off: the user went back and somewhere new.",
    seed: seed(BRANCHED, "s5"),
    render,
  },
  {
    kind: "pane",
    name: "navigator",
    title: "A stop that could not be reopened",
    about:
      '`data-state="unavailable"` marks a stop whose pane or file is gone and could not be shown ' +
      "the last time it was chosen.",
    seed: seed(BRANCHED, "s2", { s3: true }),
    render,
  },
];
