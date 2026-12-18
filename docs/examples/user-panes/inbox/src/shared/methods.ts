import { z } from "@pane-ade/sdk/server";

/*
 * One schema per server method; the host checks every call against it, the server types its
 * handlers with it and the client imports `typeof methods` (type only).
 */
const entry = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  archivedAt: z.string().nullable(),
  tagIds: z.array(z.string()),
});
const tag = z.object({ id: z.string(), name: z.string() });
const reportRow = tag.extend({ entries: z.number(), lastUsedAt: z.string().nullable() });
const report = z.object({
  totalEntries: z.number(),
  untaggedEntries: z.number(),
  tags: z.array(reportRow),
});

const body = z.string().trim().min(1, "An entry needs some text");
const tagName = z.string().trim().min(1, "A tag needs a name").max(40);

export const createEntryParams = z.object({ body, tagIds: z.array(z.string()) });
export const updateEntryParams = z.object({
  id: z.string(),
  body,
  tagIds: z.array(z.string()),
});
export const removeEntryParams = z.object({ id: z.string() });
export const archiveEntryParams = z.object({ id: z.string(), archived: z.boolean() });
/** An entry as `removeEntry` returned it, put back by `restoreEntry` (the undo of a delete). */
export const restoreEntryParams = entry;
export const createTagParams = z.object({ name: tagName });

export const methods = {
  listEntries: { result: z.array(entry) },
  createEntry: { params: createEntryParams, result: entry },
  updateEntry: { params: updateEntryParams, result: entry },
  /** Returns the removed entry so the caller can offer an undo. */
  removeEntry: { params: removeEntryParams, result: entry },
  restoreEntry: { params: restoreEntryParams, result: entry },
  archiveEntry: { params: archiveEntryParams, result: entry },
  listTags: { result: z.array(tag) },
  /** Creates an empty tag; a name that exists already (any case) returns that tag. */
  createTag: { params: createTagParams, result: tag },
  /** Read-only: the tags report pane's only call. */
  tagReport: { result: report },
};
