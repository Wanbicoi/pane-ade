import {
  type GitChange,
  type GitChangeStatus,
  type GitChanges,
  gitChangesSchema,
} from "@pane-ade/contracts/git";
import { z } from "zod";

const explorerEntryKinds = [
  "file",
  "dir",
  "symlink-file",
  "symlink-dir",
  "symlink-broken",
] as const;

export type ExplorerEntryKind = (typeof explorerEntryKinds)[number];

export const EXPLORER_MAX_ENTRIES = 1000;

/** NOTE: Upper bound for the changed-file list so a dirty checkout cannot flood the tree. */
export const EXPLORER_MAX_CHANGES = 2000;

const explorerEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  relative: z.string(),
  kind: z.enum(explorerEntryKinds),
  /** Canonical path a symlink points at; null for a broken link and absent otherwise. */
  target: z.string().nullish(),
});

export type ExplorerEntry = z.infer<typeof explorerEntrySchema>;

export const explorerListingSchema = z.object({
  /** Canonical absolute path of the listed directory; it differs from the tree's path behind a symlink. */
  dir: z.string(),
  relative: z.string(),
  entries: z.array(explorerEntrySchema),
  truncated: z.boolean(),
});

export type ExplorerListing = z.infer<typeof explorerListingSchema>;

// @unit explorer.parse-listing Validate an explorer listing response
export function parseExplorerListing(raw: unknown): ExplorerListing | null {
  const result = explorerListingSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/*
 * NOTE: The changed-file response is git's `listChanges` result, forwarded unchanged:
 * the explorer reuses git's schema and types instead of restating the shape.
 */
export type ExplorerChangeStatus = GitChangeStatus;

export type ExplorerChange = GitChange;

export type ExplorerGitChanges = GitChanges;

// @unit explorer.parse-git-changes Validate a changed-file response
export function parseExplorerGitChanges(raw: unknown): ExplorerGitChanges | null {
  const result = gitChangesSchema.safeParse(raw);
  return result.success ? result.data : null;
}

export const explorerChangedSchema = z.object({
  workspaceId: z.string(),
  /** NOTE: The folder `paths` are relative to: panes of one workspace may start their trees elsewhere. */
  root: z.string(),
  paths: z.array(z.string()),
});

export function isDirectoryKind(kind: ExplorerEntryKind): boolean {
  return kind === "dir" || kind === "symlink-dir";
}

export function isExpandableKind(kind: ExplorerEntryKind): boolean {
  return kind === "dir" || kind === "symlink-dir";
}
