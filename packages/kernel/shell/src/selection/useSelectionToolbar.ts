import type { CommandMeta, PaneSelection } from "@pane-ade/sdk";
import { type ClientRuntime, clientState, notify, useClient, workbench } from "@pane-ade/ui";
import { paneOfDomSelection, readSelection } from "@pane-ade/ui/host";
import { type RefObject, useEffect, useRef, useState } from "react";
import { anchorBelow, HIDDEN, type ToolbarAnchor, type ToolbarState } from "./toolbar-state.ts";

const TOOLBAR_SELECTOR = '[data-pane-ade-slot="selection-toolbar"]';

type SelectionRegistry = ClientRuntime["selection"];

interface SelectionToolbar {
  state: ToolbarState;
  /** Run an action on the shown selection, or open its note box when it asks for a note. */
  choose(commandId: string): void;
  /** Run the note box's action with what the user wrote. */
  submit(action: string, text: string): void;
  /** Close the toolbar and forget the selection it holds. */
  close(): void;
}

/** A selection the toolbar acts on: the pane it is in and what it says. */
interface Target {
  paneId: string;
  selection: PaneSelection;
}

/** A selection the user acted on or closed the toolbar for. */
interface Dismissed {
  paneId: string;
  text: string;
}

// @unit client.selection-anchor Place the toolbar below the selected text, or near the pane's foot
// A selection the browser does not see (drawn on a canvas) has no range, so the
// toolbar sits near the bottom of the pane instead.
function anchorFor(paneId: string): ToolbarAnchor {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const selection = document.getSelection();
  if (selection !== null && selection.rangeCount > 0 && paneOfDomSelection() === paneId) {
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return anchorBelow(rect, viewport);
  }
  const host = document.querySelector(`[data-pane-host="${CSS.escape(paneId)}"]`);
  const box = host?.getBoundingClientRect();
  if (box === undefined) {
    return anchorBelow({ left: 0, bottom: viewport.height - 64, width: 0 }, viewport);
  }
  return anchorBelow({ left: box.left + 16, bottom: box.bottom - 56, width: 0 }, viewport);
}

interface Follow {
  current: RefObject<ToolbarState>;
  dismissed: RefObject<Dismissed | undefined>;
  setState(state: ToolbarState): void;
}

// @unit client.selection-follow Show the toolbar for a pane's selection, or hide it once the selection is gone
// A pane whose selection the user already acted on keeps the toolbar away until
// the selection changes, since a pane that draws its own selection keeps it after.
function showFor(paneId: string, { current, dismissed, setState }: Follow): void {
  // @call ui.read-selection Read what the pane has selected
  const selection = readSelection(paneId);
  const shown = current.current;
  if (selection === undefined) {
    if (dismissed.current?.paneId === paneId) dismissed.current = undefined;
    // Gone from this pane; a toolbar for another pane goes too once that pane holds none.
    if (
      shown.kind === "actions" &&
      (shown.paneId === paneId || readSelection(shown.paneId) === undefined)
    ) {
      setState(HIDDEN);
    }
    return;
  }
  const old = dismissed.current;
  if (old?.paneId === paneId && old.text === selection.text) return;
  dismissed.current = undefined;
  // @call client.selection-anchor Place the toolbar below the selection
  setState({ kind: "actions", paneId, selection, anchor: anchorFor(paneId) });
}

// @unit client.selection-listen Follow the browser's selection, the views' own, the pointer and Escape
// The toolbar opens only once no pointer is still dragging a selection out, and a
// note box is left alone while the user writes. A pane that draws its own
// selection says so through its reader, or is asked as the focused pane.
// Returns the unsubscribe.
function listenToDocument(
  follow: Follow,
  selection: SelectionRegistry,
  dismiss: () => void,
): () => void {
  let dragging = false;
  let frame = 0;
  const offChange = selection.onChange((paneId) => {
    // @call client.selection-follow Show or hide the toolbar for the pane that changed
    if (!dragging && follow.current.current.kind !== "note") showFor(paneId, follow);
  });
  const check = () => {
    frame = 0;
    if (dragging || follow.current.current.kind === "note") return;
    const paneId = paneOfDomSelection() ?? clientState().focusedPaneId ?? undefined;
    if (paneId !== undefined) {
      // @call client.selection-follow Show or hide the toolbar for the pane
      showFor(paneId, follow);
      return;
    }
    const shown = follow.current.current;
    if (shown.kind === "actions" && readSelection(shown.paneId) === undefined) {
      follow.setState(HIDDEN);
    }
  };
  const schedule = () => {
    if (frame === 0) frame = requestAnimationFrame(check);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest(TOOLBAR_SELECTOR) !== null) return;
    dragging = true;
  };
  const onPointerUp = () => {
    dragging = false;
    schedule();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && follow.current.current.kind !== "hidden") dismiss();
  };
  document.addEventListener("selectionchange", schedule);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerup", onPointerUp, true);
  document.addEventListener("keydown", onKeyDown);
  return () => {
    if (frame !== 0) cancelAnimationFrame(frame);
    offChange();
    document.removeEventListener("selectionchange", schedule);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerup", onPointerUp, true);
    document.removeEventListener("keydown", onKeyDown);
  };
}

// @unit client.selection-request Collect the focused pane's selection for a key-bound action
// The action runs at once, or its note box opens; with nothing selected the
// user is told to select first.
function collectFor(
  commandId: string,
  meta: CommandMeta | undefined,
  follow: Follow,
  run: (target: Target, commandId: string) => void,
): void {
  const paneId = paneOfDomSelection() ?? clientState().focusedPaneId ?? undefined;
  // @call ui.read-selection Read the focused pane's selection
  const selection = paneId === undefined ? undefined : readSelection(paneId);
  if (paneId === undefined || selection === undefined) {
    notify({ message: "Select some text in a pane first", severity: "info" });
    return;
  }
  if (meta?.selection?.note === undefined) {
    run({ paneId, selection }, commandId);
    return;
  }
  // @call client.selection-anchor Place the note box below the selection
  follow.setState({ kind: "note", paneId, selection, anchor: anchorFor(paneId), commandId });
}

// @unit client.selection-toolbar-state Follow the selection of the panes and decide what the toolbar shows
// It opens when a pane holds a non-empty selection and no pointer is still
// dragging it out, and closes when the selection empties or on Escape. A note
// box stays until it is sent or cancelled, since writing the note takes the
// browser's selection away from the pane.
export function useSelectionToolbar(): SelectionToolbar {
  const runtime = useClient();
  const [state, setState] = useState<ToolbarState>(HIDDEN);
  const current = useRef(state);
  current.current = state;
  // A pane that draws its own selection keeps it after an action, so the toolbar stays
  // away from the selection the user acted on or closed it for until it changes.
  const dismissed = useRef<Dismissed | undefined>(undefined);
  const follow: Follow = { current, dismissed, setState };

  const metaOf = (commandId: string) =>
    runtime.commandMeta.find((command) => command.id === commandId);

  const dismiss = () => {
    const shown = current.current;
    if (shown.kind !== "hidden") {
      dismissed.current = { paneId: shown.paneId, text: shown.selection.text };
    }
    setState(HIDDEN);
  };

  const run = (target: Target, commandId: string, note?: { text: string; action: string }) => {
    dismissed.current = { paneId: target.paneId, text: target.selection.text };
    setState(HIDDEN);
    // @call ui.run-command Run the action with the selection it was shown for
    workbench.runCommand(commandId, {
      selection: target.selection,
      sourcePaneId: target.paneId,
      ...(note === undefined ? {} : { note }),
    });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: subscribe once per runtime; the listeners read the latest state through `current`.
  useEffect(() => {
    const { selection } = runtime;
    // @call client.selection-listen Follow the browser's selection and the views' own
    const offListen = listenToDocument(follow, selection, dismiss);
    // @call client.selection-request Collect the selection for a key-bound action
    const offRequest = selection.onRequest((id) => collectFor(id, metaOf(id), follow, run));
    return () => {
      offListen();
      offRequest();
    };
  }, [runtime]);

  return {
    state,
    choose: (commandId) => {
      const shown = current.current;
      if (shown.kind !== "actions") return;
      if (metaOf(commandId)?.selection?.note !== undefined) {
        setState({ ...shown, kind: "note", commandId });
        return;
      }
      run(shown, commandId);
    },
    submit: (action, text) => {
      const shown = current.current;
      if (shown.kind !== "note") return;
      run(shown, shown.commandId, { text, action });
    },
    close: dismiss,
  };
}
