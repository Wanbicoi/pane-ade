import type { CommandBarPlacement, Pane, PaneSelection } from "@pane-ade/core";
import type { ComponentType, ReactNode } from "react";

export interface PaneView {
  icon: string;
  title: (pane: Pane) => string;
  View: ComponentType<{ pane: Pane }>;
}

/**
 * Reads what is selected in a pane, on demand: the selection toolbar and selection
 * actions call it, never on every change. Undefined when nothing is selected.
 */
export type SelectionReader = () => PaneSelection | undefined;

/**
 * Names the pane to show when the focused pane closes. The kernel asks with the ids about to
 * close and takes the first answer; `undefined` means no opinion, and the server then
 * shows the stack's first tab. The answer must be an open pane that is not closing.
 */
export type CloseSuccessor = (closing: readonly string[]) => string | undefined;

/** A short status a pane reports for one pane (for example a task's running state). */
export interface PaneStatus {
  /** Machine-readable state; also exposed to other panes (a pane list colours its dot with it). */
  state: string;
  badge?: ReactNode;
  /** Lists that order panes by status put the lowest number first; no number sorts last. */
  priority?: number;
  title?: string;
  label?: string;
  detail?: string;
}

/**
 * NOTE: A React hook that reads a pane's own state and returns the status of one
 * pane, or `undefined`. The runtime calls every contributed hook on each render
 * in a fixed order, so a hook must be stable across renders like any other hook.
 */
export type PaneStatusHook = (pane: Pane) => PaneStatus | undefined;

/**
 * A component a pane package draws in the bar, such as a row of status dots. The
 * bar shows it at `side` in the default bar, sorted by `order` with the command
 * buttons; a bar config names it as `{ "widget": "<package id>.<key>" }`.
 */
export interface BarWidget {
  /** Where it sits in the desktop bar by default; left out, it is not in it. */
  side?: CommandBarPlacement["side"];
  /** Order within the region, shared with command buttons; lower comes first. */
  order?: number;
  /** Where it sits in the mobile view's bar by default; left out, it is not in it. */
  mobile?: { side: CommandBarPlacement["side"]; order?: number };
  Widget: ComponentType;
}

/** A button or menu item a pane puts in its header. */
export interface PaneHeaderAction {
  /** Stable within the pane; keys the item in the header. */
  id: string;
  label: string;
  icon: string;
  onSelect(): void;
  disabled?: boolean;
  /** A toggle: shows its state as a checkable item, and selecting it flips the state. */
  checked?: boolean;
}

/** What a pane's header shows for one pane. Every field is optional. */
export interface PaneHeader {
  /** Replaces the pane type's title for this pane. */
  title?: string;
  /** Plain text the header shows as the title's tooltip (what the pane is for); no markup is rendered. */
  hint?: string;
  /** The pane's own buttons, shown in the header or behind its menu (`layout.paneHeader`). */
  actions?: readonly PaneHeaderAction[];
}

/**
 * Reads a pane's own state and returns its header, or `undefined` to keep the defaults.
 * The runtime calls every contributed hook on each render in a fixed order, so a hook
 * must be stable across renders like any other hook.
 */
export type PaneHeaderHook = (pane: Pane) => PaneHeader | undefined;
