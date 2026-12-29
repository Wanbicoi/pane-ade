import type { Pane } from "@pane-ade/core";
import type { Snapshot } from "@pane-ade/protocol";
import type { PaneManifest } from "../shared/manifest.ts";
import type {
  BarWidget,
  CloseSuccessor,
  PaneHeaderHook,
  PaneStatusHook,
  PaneView,
} from "./pane.ts";
import type { Picker, SearchProvider } from "./search.ts";

export type CommandHandler = (args?: Record<string, unknown>) => void;

/**
 * Structural parser accepted by the push seam (a zod schema satisfies it).
 * The schema travels with the subscription, mirroring tRPC's `.input(schema)`.
 */
export interface PushParser<T> {
  safeParse(raw: unknown): { success: true; data: T } | { success: false };
}

/**
 * Where an opened pane lands: `replace` retargets a pane that may be replaced,
 * `tab` joins the source pane's stack, `split` divides it, `float` floats. `follow` joins the
 * stack of the pane the last `follow` open from the same source opened, so a chain of links
 * stays in one stack, and splits beside the source when the chain has no pane yet.
 */
export type OpenPlacement = "replace" | "tab" | "split" | "float" | "follow";

function isOpenPlacement(value: unknown): value is OpenPlacement {
  return (
    value === "replace" ||
    value === "tab" ||
    value === "split" ||
    value === "float" ||
    value === "follow"
  );
}

function textArg(args: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = args?.[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * What a link command's arguments say about an open: the pane that was clicked
 * (`sourcePaneId`, `sourcePath`, `workspaceId`) and where to open (`placement`,
 * `tab` when the pattern names none or a value that is not a placement).
 */
export function linkOpenContext(
  args: Record<string, unknown> | undefined,
): Pick<OpenRequest, "from" | "placement"> {
  return {
    from: {
      paneId: textArg(args, "sourcePaneId"),
      path: textArg(args, "sourcePath"),
      workspaceId: textArg(args, "workspaceId"),
    },
    placement: isOpenPlacement(args?.placement) ? args.placement : "tab",
  };
}

export type OpenTarget =
  | { kind: "file"; path: string; line?: number; col?: number }
  | { kind: "url"; url: string }
  | { kind: "pane"; type: string; config?: Record<string, unknown> };

export interface OpenRequest {
  target: OpenTarget;
  from?: { paneId?: string; path?: string; workspaceId?: string };
  /**
   * Whether the new pane records `from.paneId` as its **opened by** pane (`Pane.openedBy`).
   * Defaults to true. `false` still places the pane beside `from`, but the pane is opened by
   * none: a picker that is not inside the source pane (the history picker) uses it.
   */
  recordOpenedBy?: boolean;
  /** Defaults to `replace`. */
  placement?: OpenPlacement;
  /** Bring the pane into view and focus it. Defaults to true. */
  focus?: boolean;
  duplicate?: boolean;
  /** NOTE: The caller shows a failure itself, so the kernel does not report it. */
  inline?: boolean;
  view?: { id: string; data?: unknown };
}

/**
 * A target the kernel resolved: an absolute path (`workspaceId` names the workspace
 * that contains it, when one does), or a normalized http(s) URL.
 */
export type ResolvedOpenTarget =
  | { kind: "file"; path: string; workspaceId?: string; line?: number; col?: number }
  | { kind: "url"; url: string };

export interface OpenSpec {
  type: string;
  config: Record<string, unknown>;
  /** Whether this pane already shows the target; the kernel reveals it instead of opening another. */
  isSame?(pane: Pane): boolean;
  canReplace?(pane: Pane): boolean;
}

export interface Opener {
  kinds: readonly ("file" | "url")[];
  view?: string;
  match?(target: ResolvedOpenTarget, request: OpenRequest): boolean;
  open(target: ResolvedOpenTarget, request: OpenRequest): OpenSpec;
}

export type OpenResult = { ok: true; paneId: string | null } | { ok: false; message: string };

export interface ClientContext {
  registerOpener(opener: Opener): void;
  registerPicker(picker: Picker): void;
  onSnapshot(handler: (snapshot: Snapshot) => void): () => void;
  onPanesChanged(handler: (panes: readonly Pane[]) => void): () => void;
  onPaneRemoved(handler: (paneId: string) => void): () => void;
  onPush<T>(method: string, schema: PushParser<T>, handler: (params: T) => void): () => void;
  onDispose(disposable: () => void): void;
}

export interface ClientManifest extends PaneManifest {
  /**
   * Pane ids this client names by string (a command, a view, a pane type) and
   * cannot work without. A pane whose requirement is missing is not loaded, and
   * the log says which one. A pane that takes a built-in's slot satisfies
   * the id of that slot.
   */
  requires?: readonly string[];
  views?: Readonly<Record<string, PaneView>>;
  paneStatus?: Readonly<Record<string, PaneStatusHook>>;
  /** Components for the bar, keyed within the package; the bar names one `<id>.<key>`. */
  barWidgets?: Readonly<Record<string, BarWidget>>;
  paneHeader?: Readonly<Record<string, PaneHeaderHook>>;
  /** Where focus goes when the focused pane closes; the kernel takes the first pane that names one. */
  closeSuccessor?: CloseSuccessor;
  commandHandlers?: Readonly<Record<string, CommandHandler>>;
  searchProviders?: readonly SearchProvider[];
  activate?(ctx: ClientContext): void;
  dispose?(): void;
}
