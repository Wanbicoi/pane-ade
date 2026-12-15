import { Card, CardBody, type Pane } from "@pane-ade/ui";
import { type ReactElement, useMemo } from "react";
import { layoutGraph } from "./graph.ts";
import { NavigatorGraph } from "./NavigatorGraph.tsx";
import { reportNavigatorError, useNavigator } from "./state.ts";

interface Props {
  pane: Pane;
}

// @unit navigator.pane Show the history of places as a branching graph
export function NavigatorPane(_props: Props): ReactElement {
  const trail = useNavigator((state) => state.trail);
  const unavailable = useNavigator((state) => state.unavailable);
  // NOTE: The layout walks and sorts every stop; it only changes when the tree does, not on a re-render.
  const graph = useMemo(() => layoutGraph(trail), [trail]);
  return (
    <Card>
      <CardBody>
        {graph.rows.length === 0 ? (
          <span data-pane-ade-slot="empty-hint">no places yet</span>
        ) : (
          // @call navigator.graph-view Draw the history as dotted branches
          // @call navigator.go-to Go to the stop that was clicked
          <NavigatorGraph
            graph={graph}
            currentId={trail.current}
            unavailable={unavailable}
            onGoTo={(id) => void useNavigator.getState().goTo(id).catch(reportNavigatorError)}
          />
        )}
      </CardBody>
    </Card>
  );
}
