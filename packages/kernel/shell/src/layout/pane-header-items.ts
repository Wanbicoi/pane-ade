import type { Pane } from "@pane-ade/core";
import type { PaneHeaderAction } from "@pane-ade/sdk/client";
import { clientState, closePanes, trpcSend } from "@pane-ade/ui";

// One button of the pane header. The chrome buttons and a pane's own actions
// share this shape, so both render inline or behind the `...` menu the same way.
export type HeaderItem = PaneHeaderAction;

interface ChromeItemsOptions {
  pane: Pane;
  maximized?: boolean;
  closable: boolean;
  /** The pane's shown title, named by the close button. */
  title: string;
  /** The phone's header passes its own, since the phone has no tab layout to add a tab to. */
  duplicate?: () => void;
  /** A pane on a float has no maximize: a floating window is never maximized. */
  floating?: boolean;
  /** A pane that is all its float holds cannot move to a float of its own: it would only trade windows. */
  aloneInFloat?: boolean;
  /** False leaves out the move-to-float button: the arrange guide does not place floats. */
  offerFloat?: boolean;
  /** `phone` drops the split and maximize buttons, which only mean something in a tab layout. */
  placement?: "tab" | "phone";
}

export function chromeItems({
  pane,
  maximized = false,
  closable,
  title,
  // A new tab lands in the maximized stack, so the maximize stays on it.
  duplicate = () => trpcSend("pane.addTab", { paneId: pane.id }),
  floating = false,
  aloneInFloat = false,
  offerFloat = true,
  placement = "tab",
}: ChromeItemsOptions): HeaderItem[] {
  const items: HeaderItem[] = [];
  items.push({
    id: "duplicate",
    label: "Duplicate as tab",
    icon: "copy-plus",
    onSelect: duplicate,
  });
  if (placement === "tab") {
    items.push(
      {
        id: "split-down",
        label: "Split down",
        icon: "square-split-vertical",
        // A split inside the maximized tab stays in it; the server decides where the pane lands.
        onSelect: () =>
          trpcSend("pane.split", {
            paneId: pane.id,
            dir: "vertical",
            within: clientState().maximizedId ?? undefined,
          }),
      },
      {
        id: "split-right",
        label: "Split right",
        icon: "square-split-horizontal",
        onSelect: () =>
          trpcSend("pane.split", {
            paneId: pane.id,
            dir: "horizontal",
            within: clientState().maximizedId ?? undefined,
          }),
      },
    );
    if (offerFloat && !aloneInFloat) {
      items.push({
        id: "move-to-float",
        label: "Move to floating window",
        icon: "external-link",
        onSelect: () => {
          clientState().clearMax();
          trpcSend("pane.moveToFloat", { paneId: pane.id });
        },
      });
    }
    if (!floating) {
      items.push({
        id: "maximize",
        label: maximized ? "Restore pane" : "Maximize pane",
        icon: maximized ? "minimize-2" : "maximize-2",
        onSelect: () => clientState().toggleMax(pane.id),
      });
    }
  }
  if (closable) {
    items.push({
      id: "close",
      label: `Close ${title}`,
      icon: "x",
      onSelect: () => closePanes([pane.id]),
    });
  }
  return items;
}
