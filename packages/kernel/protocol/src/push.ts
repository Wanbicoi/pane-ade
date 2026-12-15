import { mobileViewSchema } from "@pane-ade/core/mobile-view";
import {
  keymapConfigSchema,
  paneSchema,
  stateRevisionSchema,
  surfaceSchema,
  workspaceSchema,
} from "@pane-ade/core/schema";
import { z } from "zod";
import { paneViewStateSchema } from "./view.ts";

/**
 * Kernel push payloads (the one-way server→client socket plane). Config is not
 * state: `state.config` carries the keymap/sections/custom-CSS flag, while the
 * snapshot stays pure workspace/pane/layout state.
 */

/*
 * NOTE: A workspace whose stored layout cannot be read. It travels with the state
 * that would have carried the tree, so the shell can offer a reset instead of
 * showing an empty workspace with no explanation.
 */
export const layoutErrorSchema = z.object({
  surfaceId: z.string(),
  message: z.string(),
});

export const stateSnapshot = z.object({
  rev: stateRevisionSchema,
  workspaces: z.array(workspaceSchema),
  activeWorkspaceId: z.string().nullable(),
  /** Every pane of every surface; `Pane.surfaceId` says where each sits. */
  panes: z.array(paneSchema),
  /** Every surface by id: each workspace's and each dock side's. */
  surfaces: z.record(z.string(), surfaceSchema),
  /** Present only when the active workspace's stored layout is unreadable. */
  layoutError: layoutErrorSchema.optional(),
  /** Every workspace's mobile view, by workspace id; a workspace missing here has shown nothing yet. */
  mobile: z.record(z.string(), mobileViewSchema).optional(),
});

export const stateConfig = z.object({
  keymap: keymapConfigSchema,
  sections: z.record(z.string(), z.unknown()),
  customCss: z.boolean(),
});

/** The panes of one surface, replacing the client's copy of them. */
export const statePanes = z.object({
  rev: stateRevisionSchema,
  surfaceId: z.string(),
  panes: z.array(paneSchema),
});

/** One surface after a change, replacing the client's copy of it. */
export const stateSurface = z.object({
  rev: stateRevisionSchema,
  /** Its `root` is null when it holds no tree, or when the stored one is unreadable. */
  surface: surfaceSchema,
  layoutError: layoutErrorSchema.optional(),
});

/** A surface that no longer exists: a removed workspace's. */
export const stateSurfaceRemoved = z.object({
  rev: stateRevisionSchema,
  id: z.string(),
});

export const stateMobile = z.object({
  rev: stateRevisionSchema,
  workspaceId: z.string(),
  view: mobileViewSchema,
});

export const customCssChanged = z.object({ present: z.boolean() });

/** Files that changed on disk in one workspace's host, spelled as the panes that watch them named them. */
const fileChanged = z.object({ workspaceId: z.string(), paths: z.array(z.string()) });

/** Code one `pane-ade eval` call asks the open browser tab to run; it answers with `eval.result`. */
export const evalRun = z.object({ id: z.string(), code: z.string() });

/** The browser's answer to one `eval.run`: its JSON value, or the message it threw. */
export const evalResult = z.object({
  id: z.string(),
  ok: z.boolean(),
  value: z.unknown().optional(),
  error: z.string().optional(),
});
export type EvalResult = z.infer<typeof evalResult>;

/*
 * NOTE: Closed catalog of kernel push topics. The socket transport stays generic
 * `(string, unknown)`; this catalog only types the kernel's server-side emits
 * and drives the topic-namespace collision check. Pane pushes are owned by
 * their pane, which passes its own schema to the seam directly
 * (schema-parameterized, mirroring tRPC).
 */
export const kernelPushes = {
  "state.snapshot": stateSnapshot,
  "state.config": stateConfig,
  "state.panes": statePanes,
  "state.surface": stateSurface,
  "state.surfaceRemoved": stateSurfaceRemoved,
  /** One workspace's mobile view, shared by every phone. */
  "state.mobile": stateMobile,
  /** One pane's view state; it carries no `rev` because it never touches panes or layout. */
  "state.view": paneViewStateSchema,
  "config.customCssChanged": customCssChanged,
  "file.changed": fileChanged,
  "eval.run": evalRun,
} as const;

export type PushName = keyof typeof kernelPushes;
export type PushParams<N extends PushName> = z.infer<(typeof kernelPushes)[N]>;
