import type { ReactElement } from "react";
import type { Graph, GraphEdge } from "./graph.ts";

/** The height of one row, and the width of one lane, in pixels. The graph draws to this grid. */
const ROW = 26;
const LANE = 16;
const DOT = 4;

const x = (lane: number): number => lane * LANE + LANE / 2;
const y = (row: number): number => row * ROW + ROW / 2;

function edgePath({ from, to }: GraphEdge): string {
  if (from.lane === to.lane) return `M ${x(from.lane)} ${y(from.row)} V ${y(to.row)}`;
  const turn = to.lane > from.lane ? DOT * 2 : -DOT * 2;
  return [
    `M ${x(from.lane)} ${y(from.row)}`,
    `V ${y(to.row) - DOT * 2}`,
    `Q ${x(from.lane)} ${y(to.row)} ${x(from.lane) + turn} ${y(to.row)}`,
    `H ${x(to.lane)}`,
  ].join(" ");
}

interface Props {
  graph: Graph;
  currentId: string | null;
  /** Stops that could not be shown the last time they were chosen. */
  unavailable: Readonly<Record<string, true>>;
  onGoTo: (id: string) => void;
}

// @unit navigator.graph-view Draw the history as a git-style graph of dotted branches
// Each stop is a dot in the lane of its branch and a row to click; a dotted line joins it
// to the stop it came from. Where a lane splits off is where the user went somewhere new
// after going back. The theme draws the dots and lines through the slots; the grid is
// fixed here so the dots and the rows line up in any theme.
export function NavigatorGraph({ graph, currentId, unavailable, onGoTo }: Props): ReactElement {
  const width = Math.max(graph.lanes, 1) * LANE;
  const stateOf = (id: string): "current" | "unavailable" | undefined =>
    id === currentId ? "current" : unavailable[id] ? "unavailable" : undefined;
  return (
    <div data-pane-ade-slot="navigator-graph" style={{ position: "relative" }}>
      <svg
        data-pane-ade-slot="navigator-lanes"
        width={width}
        height={graph.rows.length * ROW}
        aria-hidden="true"
        style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}
      >
        {graph.edges.map((edge) => (
          <path
            key={edge.childId}
            data-pane-ade-slot="navigator-edge"
            data-state={stateOf(edge.childId)}
            d={edgePath(edge)}
            fill="none"
          />
        ))}
        {graph.rows.map(({ stop, row, lane }) => (
          <circle
            key={stop.id}
            data-pane-ade-slot="navigator-node"
            data-state={stateOf(stop.id)}
            cx={x(lane)}
            cy={y(row)}
            r={DOT}
          />
        ))}
      </svg>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {graph.rows.map(({ stop }) => (
          <li key={stop.id}>
            <button
              type="button"
              data-pane-ade-slot="navigator-row"
              data-state={stateOf(stop.id)}
              aria-current={stop.id === currentId ? "step" : undefined}
              title={stop.place.label}
              style={{ display: "flex", height: ROW, width: "100%", paddingLeft: width + LANE / 2 }}
              onClick={() => onGoTo(stop.id)}
            >
              <span data-pane-ade-slot="navigator-label">{stop.place.label}</span>
              <span data-pane-ade-slot="navigator-kind">{stop.place.paneType}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
