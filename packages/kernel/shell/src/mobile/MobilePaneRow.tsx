import {
  Badge,
  Icon,
  ListItem,
  ListItemButton,
  type Pane,
  useClient,
  usePaneStatus,
  usePaneTitle,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import { UNKNOWN_PANE_ICON } from "../panes/UnknownPane.tsx";

interface Props {
  pane: Pane;
  active: boolean;
  onShow: () => void;
}

// @unit client.mobile-pane-row One pane in the all-panes list: icon, title, status and a desktop mark
// A pane type that has not declared it works at phone width is marked
// `desktop`, so the user knows before opening it.
export function MobilePaneRow({ pane, active, onShow }: Props): ReactElement {
  const runtime = useClient();
  const definition = runtime.panes[pane.type];
  // @call ui.use-pane-status Read the status the panes report for this pane
  const status = usePaneStatus(pane);
  // @call ui.use-pane-title Name the pane by its live title
  const title = usePaneTitle(pane);
  return (
    <ListItem active={active} data-state={status?.state}>
      <ListItemButton
        aria-label={title}
        aria-current={active ? "true" : undefined}
        onClick={onShow}
      >
        <Icon name={definition?.icon ?? UNKNOWN_PANE_ICON} />
        <span data-pane-ade-slot="mobile-row-title">{title}</span>
        {status?.badge}
        {definition?.traits?.narrow !== true && <Badge variant="muted">desktop</Badge>}
      </ListItemButton>
    </ListItem>
  );
}
