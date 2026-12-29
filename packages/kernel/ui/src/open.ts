import { parseExternalUrl } from "@pane-ade/core";
import { shownPaneId } from "@pane-ade/core/mobile-view";
import type {
  Opener,
  OpenRequest,
  OpenResult,
  OpenSpec,
  ResolvedOpenTarget,
} from "@pane-ade/sdk/client";
import { clientState } from "./active.ts";
import { resolveFileTarget, type WorkspaceRoot } from "./file-target.ts";
import {
  createMobilePane,
  mobileViewOf,
  mobileWorkspaceFor,
  showMobilePane,
  workspacePanes,
} from "./mobile.ts";
import { reportError } from "./notifications.ts";
import { focusPane, showPane } from "./reveal.ts";
import { getRuntime } from "./runtime.ts";
import { shellWorkspaceId } from "./shell-workspace.ts";
import { floatPanes } from "./surfaces.ts";
import { trpcMutate, trpcSend } from "./trpc.ts";
import type { Pane } from "./types.ts";
import { setPaneView } from "./view.ts";

type Plan =
  | { ok: true; spec: OpenSpec; target?: ResolvedOpenTarget }
  | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// @unit ui.resolve-open-target Turn a requested target into a file inside a workspace or a URL
// A URL passes only when it is a plain http(s) address. A relative file path
// resolves from the asking pane's file or from the workspace.
function resolveTarget(request: OpenRequest): ResolvedOpenTarget | string {
  const { target, from } = request;
  if (target.kind === "pane") return "a pane target has no opener";
  if (target.kind === "url") {
    const url = parseExternalUrl(target.url);
    return url ? { kind: "url", url } : `refusing to open link: ${target.url}`;
  }
  const fileTarget = { path: target.path, line: target.line, col: target.col };
  const state = clientState();
  // NOTE: A path names a file on one host, so only the workspaces on the asking workspace's host
  // can contain it: `/srv/app` here and `/srv/app` on another host are different folders.
  const asking =
    state.workspaces.find((workspace) => workspace.id === from?.workspaceId) ??
    state.workspaces.find((workspace) => workspace.id === shellWorkspaceId(state));
  const roots: WorkspaceRoot[] = state.workspaces
    .filter((workspace) => asking === undefined || workspace.host === asking.host)
    .map((workspace) => ({ id: workspace.id, path: workspace.path }));
  // @call ui.resolve-file-target Resolve the file in its workspace
  const resolution = resolveFileTarget(fileTarget, {
    sourcePath: from?.path ?? null,
    workspaceId: from?.workspaceId ?? null,
    roots,
    activeWorkspaceId: shellWorkspaceId(state),
  });
  if (!resolution.ok) return resolution.message;
  return {
    kind: "file",
    path: resolution.absolutePath,
    workspaceId: resolution.workspaceId,
    ...(resolution.line !== undefined ? { line: resolution.line } : {}),
    ...(resolution.col !== undefined ? { col: resolution.col } : {}),
  };
}

// @unit ui.pick-opener Choose the opener that claims a resolved target
// The latest registered opener whose `match` accepts the target wins, else the
// latest general one; a requested `view` selects only openers of that view.
function pickOpener(
  target: ResolvedOpenTarget,
  request: OpenRequest,
  openers: readonly Opener[],
): Opener | undefined {
  const claimers = openers.filter(
    (opener) => opener.kinds.includes(target.kind) && opener.view === request.view?.id,
  );
  return (
    claimers.find((opener) => opener.match?.(target, request) === true) ??
    claimers.find((opener) => opener.match === undefined)
  );
}

// @unit ui.plan-open Resolve a request and ask the claiming opener for the pane it wants
// A `pane` target needs no opener: a singleton pane type counts as already
// shown, so opening it again reveals the existing one. Its source may retarget
// the pane of the type it opened before (a list showing one item after another),
// never a pane another source opened.
function planOpen(request: OpenRequest): Plan {
  const { target } = request;
  if (target.kind === "pane") {
    const definition = getRuntime().panes[target.type];
    if (!definition) return { ok: false, message: `unknown pane type: ${target.type}` };
    const source = request.from?.paneId;
    return {
      ok: true,
      spec: {
        type: target.type,
        config: target.config ?? {},
        isSame: () => definition.singleton === true,
        canReplace: (pane) => source !== undefined && pane.openedBy === source,
      },
    };
  }
  // @call ui.resolve-open-target Resolve the target
  const resolved = resolveTarget(request);
  if (typeof resolved === "string") return { ok: false, message: resolved };
  // @call ui.pick-opener Choose the opener
  const opener = pickOpener(resolved, request, getRuntime().openers);
  if (!opener) return { ok: false, message: `no pane registered an opener for ${resolved.kind}` };
  return { ok: true, spec: opener.open(resolved, request), target: resolved };
}

function preferred(panes: readonly Pane[], focusedPaneId: string | null): Pane | undefined {
  return (
    panes.find((pane) => pane.id === focusedPaneId) ??
    panes.slice().sort((a, b) => b.sort - a.sort)[0]
  );
}

function differs(pane: Pane, config: Record<string, unknown>): boolean {
  const current = isRecord(pane.config) ? pane.config : {};
  return Object.entries(config).some(([key, value]) => current[key] !== value);
}

// @unit ui.place-mobile-pane Create the requested pane in the workspace the mobile view shows
// A mobile view has no stacks and no floating layer, so the placement asked
// for does not apply. The pane is a pane of the workspace like any other: it
// joins the outermost first stack as a silent tab, never floating, so the
// desktop keeps what it shows.
async function placeMobilePane(
  spec: OpenSpec,
  workspaceId: string,
  request: OpenRequest,
): Promise<Pane | null> {
  const { type, config } = spec;
  const from = request.from?.paneId;
  const known = from !== undefined && clientState().panes.some((pane) => pane.id === from);
  // @call ui.create-mobile-pane Create the pane in the workspace as a silent tab
  return createMobilePane(
    workspaceId,
    type,
    config,
    known && request.recordOpenedBy !== false ? from : undefined,
  );
}

// The workspace pane or the float pane an open request came from. A dock pane is no source.
function sourcePane(paneId: string): Pane | undefined {
  const state = clientState();
  return (
    state.panes.find((pane) => pane.id === paneId) ??
    floatPanes(state).find((pane) => pane.id === paneId)
  );
}

// @unit ui.split-beside Create the requested pane as a split beside its source
function splitBeside(spec: OpenSpec, source: Pane): Promise<Pane | null> {
  const { type, config } = spec;
  // @call server.app-split-pane Divide the source pane's stack beside it
  return trpcMutate("pane.split", { paneId: source.id, dir: "horizontal", type, config });
}

// The chains of `follow` opens, kept per client runtime. Each source pane maps to the pane its
// last follow open created; a pane that is gone no longer counts, so the next follow starts the
// chain again. A queue per source runs its follow opens in turn, so two in flight cannot both split.
interface FollowChains {
  tips: Map<string, string>;
  queues: Map<string, Promise<unknown>>;
}

const followChainsByRuntime = new WeakMap<object, FollowChains>();

function followChains(): FollowChains {
  const runtime = getRuntime();
  const existing = followChainsByRuntime.get(runtime);
  if (existing) return existing;
  const chains: FollowChains = { tips: new Map(), queues: new Map() };
  followChainsByRuntime.set(runtime, chains);
  return chains;
}

// @unit ui.place-follow-pane Open a follow link as a tab on the chain tip of its source
// The tip is the pane the last follow open from this source made, wherever the user moved it.
// A tab joins the tip's stack and becomes the new tip. With no live tip, the link splits
// beside the source and starts the chain.
async function placeFollowPane(spec: OpenSpec, source: Pane): Promise<Pane | null> {
  const { type, config } = spec;
  const chains = followChains();
  const run = async (): Promise<Pane | null> => {
    const tipId = chains.tips.get(source.id);
    const tip = tipId === undefined ? undefined : sourcePane(tipId);
    let created: Pane | null;
    if (tip) {
      // @call server.app-add-tab Open a tab in the chain tip's stack
      created = await trpcMutate("pane.addTab", { paneId: tip.id, type, config });
    } else {
      // @call ui.split-beside Start the chain with a split beside the source
      created = await splitBeside(spec, source);
    }
    if (created) chains.tips.set(source.id, created.id);
    return created;
  };
  const queued = (chains.queues.get(source.id) ?? Promise.resolve()).then(run, run);
  chains.queues.set(
    source.id,
    queued.catch(() => undefined),
  );
  return queued;
}

// @unit ui.place-pane Create the requested pane as a tab, a split, a follow or a floating pane
// A float is a new window holding the pane. A tab with no stack to join (no source) is a silent
// tab of the outermost stack, so it never splits; a source on a float has a stack like any other.
// A `split` or a `replace` that found nothing to retarget creates the pane without an anchor,
// which splits the layout. A `follow` with no source is a silent tab, as a `tab` is.
async function placePane(spec: OpenSpec, request: OpenRequest): Promise<Pane | null> {
  const { type, config } = spec;
  const placement = request.placement ?? "replace";
  const fromId = request.from?.paneId;
  const source = fromId === undefined ? undefined : sourcePane(fromId);
  // An open request names its source; the pane is opened by it unless the request says not.
  const openedBy = source && request.recordOpenedBy !== false ? { openedBy: source.id } : {};
  if (placement === "float") {
    // @call server.app-create-pane Create a pane in a new float
    return trpcMutate("pane.create", { type, config, floating: true, ...openedBy });
  }
  if (!source) {
    // @call server.app-create-pane Create a silent tab of the outermost stack, or a pane without an anchor
    return trpcMutate("pane.create", {
      type,
      config,
      ...(placement === "tab" || placement === "follow" ? { activate: false } : {}),
      ...openedBy,
    });
  }
  if (placement === "follow") {
    // @call ui.place-follow-pane Join the chain of this source
    return placeFollowPane(spec, source);
  }
  if (placement === "tab") {
    // @call server.app-add-tab Open a tab in the source pane's stack
    return trpcMutate("pane.addTab", { paneId: source.id, type, config });
  }
  // @call ui.split-beside Split beside the source pane
  return splitBeside(spec, source);
}

// @unit ui.find-shown-pane Find the pane that already shows the requested target
// The opener recognizes its own panes; the focused one wins over the newest.
function findShownPane(spec: OpenSpec, ofType: readonly Pane[], focusedPaneId: string | null) {
  return preferred(
    ofType.filter((pane) => spec.isSame?.(pane) === true),
    focusedPaneId,
  );
}

// @unit ui.find-replaceable Find a pane of the type that the opener lets a new target replace
function findReplaceablePane(
  spec: OpenSpec,
  ofType: readonly Pane[],
  focusedPaneId: string | null,
) {
  return preferred(
    ofType.filter((pane) => spec.canReplace?.(pane) !== false),
    focusedPaneId,
  );
}

// @unit ui.mark-landing Say which line an open landed on, so the pane shows it as a restore
// An open at a line writes the line into the landed pane's view, in the `path`/`line`/`col`
// shape a pane already reads, and stamps it as a restore. The pane then moves to the line and
// flashes it, even when it already showed that file at that line, so a repeat open still
// marks it. A target without a line says nothing.
function markLanding(paneId: string, target: ResolvedOpenTarget | undefined): void {
  if (target?.kind !== "file" || target.line === undefined) return;
  // @call ui.set-pane-view Record the landed line and stamp it as a restore
  setPaneView(
    paneId,
    { path: target.path, line: target.line, col: target.col ?? 1 },
    { restoredAt: Date.now() },
  );
}

// @unit ui.carry-out-open Reveal, retarget or create the pane an opener asked for
// In order: a pane that already shows the target is revealed (with the
// requested position merged in), then `replace` retargets a replaceable pane,
// then a new pane is placed. A request handled by a mobile view looks at the
// panes of the workspace that view shows, prefers the one it shows, and shows
// the result there. Whichever pane lands on the target is marked with its line.
async function carryOut(
  spec: OpenSpec,
  request: OpenRequest,
  target: ResolvedOpenTarget | undefined,
): Promise<OpenResult> {
  const state = clientState();
  // @call ui.mobile-workspace-for Decide which workspace's mobile view handles the request
  const mobileWorkspace = mobileWorkspaceFor(request.from?.paneId);
  const mobile = mobileWorkspace !== null;
  const panes = mobile
    ? workspacePanes(state, mobileWorkspace)
    : [...state.panes, ...floatPanes(state)];
  const focusedPaneId = mobile
    ? shownPaneId(mobileViewOf(state, mobileWorkspace))
    : state.focusedPaneId;
  // NOTE: A caller that keeps focus (a list the user is browsing) still sees the pane.
  const reveal = (paneId: string): void => {
    if (mobile) {
      // @call ui.show-mobile-pane Show it in the mobile view
      showMobilePane(paneId, { focus: request.focus !== false });
      return;
    }
    if (request.focus !== false) focusPane(paneId);
    else showPane(paneId);
  };
  const ofType = panes.filter((pane) => pane.type === spec.type);

  if (request.duplicate !== true) {
    // @call ui.find-shown-pane Reveal the pane that already shows the target
    const shown = findShownPane(spec, ofType, focusedPaneId);
    if (shown) {
      if (differs(shown, spec.config)) {
        const current = isRecord(shown.config) ? shown.config : {};
        // @call server.app-update-pane Merge the requested position into the shown pane
        trpcSend("pane.update", { paneId: shown.id, config: { ...current, ...spec.config } });
      }
      // @call ui.mark-landing Mark the line the shown pane was asked to show
      markLanding(shown.id, target);
      reveal(shown.id);
      return { ok: true, paneId: shown.id };
    }
  }

  if ((request.placement ?? "replace") === "replace") {
    // @call ui.find-replaceable Retarget a pane the pane allows to be replaced
    const replaceable = findReplaceablePane(spec, ofType, focusedPaneId);
    if (replaceable) {
      // @call server.app-update-pane Retarget the pane
      trpcSend("pane.update", { paneId: replaceable.id, config: spec.config });
      // @call ui.mark-landing Mark the line the retargeted pane was asked to show
      markLanding(replaceable.id, target);
      reveal(replaceable.id);
      return { ok: true, paneId: replaceable.id };
    }
  }

  // @call ui.place-pane Place a new pane
  // @call ui.place-mobile-pane Place it in the mobile view's workspace instead
  const created = await (mobile
    ? placeMobilePane(spec, mobileWorkspace, request)
    : placePane(spec, request));
  if (created?.id) {
    // @call ui.mark-landing Mark the line the new pane was asked to show
    markLanding(created.id, target);
    reveal(created.id);
  }
  return { ok: true, paneId: created?.id ?? null };
}

function failed(
  error: unknown,
  request: OpenRequest,
  severity: "warning" | "error" = "error",
): OpenResult {
  if (request.inline !== true) reportError(error, { severity, source: "workbench.open" });
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}

// @unit ui.open Show a thing: reveal it, retarget a pane, or place a new one
// One flow for every opener: resolve the target, ask the opener which pane it
// wants, then reveal a pane that already shows it, retarget a replaceable one,
// or place a new pane. A failure is reported unless the caller shows it inline.
export async function open(request: OpenRequest): Promise<OpenResult> {
  try {
    // @call ui.plan-open Resolve the target and ask the opener for its pane
    const plan = planOpen(request);
    if (!plan.ok) return failed(plan.message, request, "warning");
    // @call ui.carry-out-open Reveal, retarget or create the pane
    return await carryOut(plan.spec, request, plan.target);
  } catch (error) {
    return failed(error, request);
  }
}
