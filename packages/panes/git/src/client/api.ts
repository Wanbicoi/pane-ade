import { trpcQuery } from "@pane-ade/ui";
import {
  type FileDiff,
  type FilePatch,
  type GitChanges,
  type GitListChangesParams,
  type GitReadDiffParams,
  type GitReadPatchParams,
  parseFileDiff,
  parseFilePatch,
  parseGitChanges,
} from "../shared/index.ts";

declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "git.readDiff": { input: GitReadDiffParams; output: unknown };
    "git.readPatch": { input: GitReadPatchParams; output: unknown };
    "git.listChanges": { input: GitListChangesParams; output: unknown };
  }
}

// @unit git.read-diff Fetch both sides of a file's diff, from git or from another file
export async function readDiff(
  workspaceId: string,
  path: string,
  range?: string,
  root?: string,
  against?: string,
): Promise<FileDiff> {
  // @call git.method-read-diff Ask the server for both sides of the diff
  // @call ui.trpc-query Send the request
  const raw = await trpcQuery("git.readDiff", {
    workspaceId,
    path,
    ...(root !== undefined ? { root } : {}),
    ...(range ? { range } : {}),
    ...(against !== undefined ? { against } : {}),
  });
  const diff = parseFileDiff(raw);
  if (!diff) throw new Error("invalid diff response");
  return diff;
}

/** How a patch is read: against which range and checkout, and with which whitespace rule. */
interface PatchRequest {
  range?: string;
  root?: string;
  ignoreWhitespace?: boolean;
  /** Resolve the range again instead of reusing what an earlier read resolved. */
  fresh?: boolean;
}

// @unit git.read-patch Fetch a file's changes as a unified diff
export async function readPatch(
  workspaceId: string,
  path: string,
  { range, root, ignoreWhitespace, fresh }: PatchRequest = {},
): Promise<FilePatch> {
  // @call git.method-read-patch Ask the server for the file's patch
  // @call ui.trpc-query Send the request
  const raw = await trpcQuery("git.readPatch", {
    workspaceId,
    path,
    ...(root !== undefined ? { root } : {}),
    ...(range ? { range } : {}),
    ...(ignoreWhitespace ? { ignoreWhitespace } : {}),
    ...(fresh ? { fresh } : {}),
  });
  const patch = parseFilePatch(raw);
  if (!patch) throw new Error("invalid patch response");
  return patch;
}

// @unit git.read-changes Fetch the files a review covers
export async function readChanges(
  workspaceId: string,
  range?: string,
  root?: string,
): Promise<GitChanges> {
  // @call git.method-list-changes Ask the server which files the range changes
  // @call ui.trpc-query Send the request
  const raw = await trpcQuery("git.listChanges", {
    workspaceId,
    ...(root !== undefined ? { root } : {}),
    ...(range ? { range } : {}),
  });
  const changes = parseGitChanges(raw);
  if (!changes) throw new Error("invalid change list response");
  return changes;
}
