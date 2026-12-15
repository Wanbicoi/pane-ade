import { z } from "@pane-ade/sdk/server";

/*
 * One schema per server method. The host checks every call against this map before it reaches
 * the pane's process, the server reuses the same schemas to type its handlers, and the client
 * imports `typeof methods` (type only) to type `paneClient`.
 */
const todoTitle = z.string().trim().min(1, "A todo needs a title");
const todo = z.object({ id: z.string(), title: z.string(), completedAt: z.string().nullable() });

export const createParams = z.object({ title: todoTitle });
export const updateParams = z.object({
  id: z.string(),
  title: todoTitle.optional(),
  done: z.boolean().optional(),
});
export const moveParams = z.object({ id: z.string(), beforeId: z.string().nullable() });
export const removeParams = z.object({ id: z.string() });

export const methods = {
  list: { result: z.array(todo) },
  create: { params: createParams, result: todo },
  update: { params: updateParams, result: todo },
  move: { params: moveParams, result: z.boolean() },
  remove: { params: removeParams, result: z.boolean() },
};
