import { useClient } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  widget: string;
}

// @unit client.bar-widget Render a widget a pane contributes to the bar
// The bar knows the widget by its `<pane id>.<key>` name only. A name no loaded
// pane contributes renders nothing, so a stale config or a removed pane cannot
// break the bar.
export function WidgetView({ widget }: Props): ReactElement | null {
  const contributed = useClient().barWidgets[widget];
  if (!contributed) return null;
  const { Widget } = contributed;
  return <Widget />;
}
