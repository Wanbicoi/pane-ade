import { STACK_HEADERS, type StackHeader } from "@pane-ade/core";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  trpcSend,
} from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  /** A pane of the group: the server finds the group's stack through it. */
  paneId: string;
  /** The position the group shows now, its own or the configured default. */
  current: StackHeader;
  /** A left or right strip labels its buttons, as the maximize button does. */
  vertical: boolean;
}

// @unit client.guide-position-menu Choose where a group's tab strip sits, from the arrange guide
// The same per-group `header` the stack commands set; "default" clears it, so the configured position applies again.
export function GuidePositionMenu({ paneId, current, vertical }: Props): ReactElement {
  const set = (header: StackHeader | null): void => {
    // @call server.app-set-stack-header Store the group's strip position
    void trpcSend("pane.setStackHeader", { paneId, header });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size={vertical ? "xs" : "icon"}
            title="Tab strip position"
            aria-label="Tab strip position"
          />
        }
      >
        <Icon name="panel-top" />
        {vertical && "Position"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {STACK_HEADERS.map((header) => (
          <DropdownMenuItem key={header} onClick={() => set(header)}>
            {header}
            {header === current ? " (now)" : ""}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => set(null)}>default</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
