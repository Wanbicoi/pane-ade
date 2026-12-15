import { type Pane, paneSurfaceKind, panesOf, readPaneHeaderConfig } from "@pane-ade/core";
import type { PaneHeaderAction } from "@pane-ade/sdk/client";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  useClientState,
} from "@pane-ade/ui";
import { type ReactElement, useRef } from "react";
import { PaneHeaderButton } from "./PaneHeaderButton.tsx";
import { PaneHeaderMenuItem } from "./PaneHeaderMenuItem.tsx";
import { PaneHeaderSeparator } from "./PaneHeaderSeparator.tsx";
import { chromeItems } from "./pane-header-items.ts";
import { useHeaderOverflow } from "./use-header-overflow.ts";

interface Props {
  pane: Pane;
  /** The phone has no maximize, so it leaves this out. */
  maximized?: boolean;
  closable: boolean;
  /** The pane's shown title, named by the close button. */
  title: string;
  paneActions: readonly PaneHeaderAction[];
  /** The phone's header passes its own duplicate, since the phone has no tab layout to add a tab to. */
  duplicate?: () => void;
  placement?: "tab" | "phone";
}

// @unit client.pane-header-actions Render a pane's buttons inline or behind the `...` menu, and fold them into the menu when the header is narrow
// `layout.paneHeader` picks each group's place: inline in the header, or behind the `...`
// trigger. The menu always lists every action (chrome buttons first, then the pane's own),
// so a narrow header can fall back to it without a second render: the header hook marks the row
// with `data-overflow` when its inline buttons no longer fit, and the stylesheet then shows the
// trigger and hides the inline buttons. The desktop header and the phone's header share this row.
export function PaneHeaderActions({
  pane,
  maximized = false,
  closable,
  title,
  paneActions,
  duplicate,
  placement,
}: Props): ReactElement {
  // Read the sections, not the config object: a fresh object on each read would re-render forever.
  const sections = useClientState((s) => s.config?.sections);
  const { chromeButtons, paneButtons } = readPaneHeaderConfig(sections);
  const floating = useClientState((s) => paneSurfaceKind(s.surfaces, pane) === "float");
  const aloneInFloat = useClientState((s) => {
    const surface = s.surfaces[pane.surfaceId];
    return surface?.kind === "float" && panesOf(surface.root).every((id) => id === pane.id);
  });
  const chrome = chromeItems({
    pane,
    maximized,
    closable,
    title,
    duplicate,
    floating,
    aloneInFloat,
    placement,
  });
  const inlineChrome = chromeButtons === "always-visible";
  const inlinePane = paneButtons === "always-visible";
  const collapsed = !inlineChrome || !inlinePane;
  const inlinePaneItems = inlinePane ? paneActions : [];
  const inlineChromeItems = inlineChrome ? chrome : [];
  // The menu lists the chrome buttons in reverse of the inline order: close first.
  const menuChrome = [...chrome].reverse();
  const hasMenu = menuChrome.length + paneActions.length > 0;
  const rowRef = useRef<HTMLDivElement>(null);
  useHeaderOverflow(rowRef);

  return (
    <div ref={rowRef} data-pane-ade-slot="pane-actions" data-collapsed={collapsed || undefined}>
      {inlinePaneItems.map((item) => (
        <PaneHeaderButton key={`pane:${item.id}`} item={item} />
      ))}
      {inlinePaneItems.length > 0 && inlineChromeItems.length > 0 && <PaneHeaderSeparator />}
      {inlineChromeItems.map((item) => (
        <PaneHeaderButton key={item.id} item={item} />
      ))}
      {hasMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                title="Pane menu"
                aria-label="Pane menu"
                data-menu-trigger=""
              />
            }
          >
            <Icon name="ellipsis" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menuChrome.map((item) => (
              <PaneHeaderMenuItem key={item.id} item={item} />
            ))}
            {menuChrome.length > 0 && paneActions.length > 0 && <DropdownMenuSeparator />}
            {paneActions.map((item) => (
              <PaneHeaderMenuItem key={`pane:${item.id}`} item={item} />
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
