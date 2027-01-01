import { barConfigSchema, DEFAULT_BAR } from "@pane-ade/core";
import { parseWithSchema } from "@pane-ade/sdk";
import { type Pane, useClient } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { BarView } from "./BarView.tsx";
import { composeDefaultBar, DESKTOP_REGIONS } from "./defaultBar.ts";

interface Props {
  pane: Pane;
}

// @unit client.bar-pane Render a bar of command buttons and command menus (headless)
// The bar is a list of entries per region. A region the config leaves
// out is composed from the commands that publish a `bar` placement, so a
// removed pane removes its button. An entry naming a command that is not
// registered renders disabled instead of failing, so a stale user config
// cannot break the shell. The slots keep their `topbar` names because the
// bar renders in the top bar position.
export function BarPane({ pane }: Props): ReactElement {
  const runtime = useClient();
  const config = parseWithSchema(barConfigSchema, pane.config) ?? DEFAULT_BAR;
  // @call client.bar-default-entries Compose the default entries
  const bar = composeDefaultBar(config, runtime.commandMeta, runtime.barWidgets);
  return (
    <header data-pane-ade-slot="topbar">
      {/* @call client.bar-view Render the regions */}
      <BarView bar={bar} regions={DESKTOP_REGIONS} />
    </header>
  );
}
