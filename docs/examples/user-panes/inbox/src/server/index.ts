import { randomUUID } from "node:crypto";
import { defineServerPane, method, type PaneHostContext } from "@pane-ade/sdk/server";
import { type Kysely, sql } from "kysely";
import type { Entry, Tag, TagReport } from "../shared/index.ts";
import {
  archiveEntryParams,
  createEntryParams,
  createTagParams,
  removeEntryParams,
  restoreEntryParams,
  updateEntryParams,
} from "../shared/methods.ts";

/*
 * The database schema. Three tables: entries, tags and the many-to-many link between them.
 * A tag exists on its own (an "empty" tag has no entry_tag rows), so creating one never needs
 * an entry. Timestamps are ISO-8601 text, which sorts the same as time.
 */
interface InboxSchema {
  entry: {
    id: string;
    body: string;
    created_at: string;
    updated_at: string;
    archived_at: string | null;
  };
  tag: { id: string; name: string; created_at: string };
  entry_tag: { entry_id: string; tag_id: string };
}

const migrations = {
  "0001_inbox": {
    async up(db: Kysely<InboxSchema>): Promise<void> {
      await db.schema
        .createTable("entry")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("body", "text", (col) => col.notNull())
        .addColumn("created_at", "text", (col) => col.notNull())
        .addColumn("updated_at", "text", (col) => col.notNull())
        .execute();
      // The list shows newest first.
      await db.schema.createIndex("entry_created_at").on("entry").column("created_at").execute();

      await db.schema
        .createTable("tag")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("name", "text", (col) => col.notNull())
        .addColumn("created_at", "text", (col) => col.notNull())
        .execute();
      // Unique ignoring case: "Work" and "work" are one tag.
      await sql`CREATE UNIQUE INDEX tag_name_nocase ON tag (name COLLATE NOCASE)`.execute(db);

      await db.schema
        .createTable("entry_tag")
        .addColumn("entry_id", "text", (col) =>
          col.notNull().references("entry.id").onDelete("cascade"),
        )
        .addColumn("tag_id", "text", (col) =>
          col.notNull().references("tag.id").onDelete("cascade"),
        )
        .addPrimaryKeyConstraint("entry_tag_pk", ["entry_id", "tag_id"])
        .execute();
      // "Which entries carry this tag" is the report's question.
      await db.schema.createIndex("entry_tag_tag").on("entry_tag").column("tag_id").execute();
    },
  },
  "0002_archive": {
    async up(db: Kysely<InboxSchema>): Promise<void> {
      // Archived entries leave the inbox but stay searchable and countable.
      await db.schema.alterTable("entry").addColumn("archived_at", "text").execute();
    },
  },
};

type InboxDatabase = Kysely<InboxSchema>;

// One handle per child process: the host runs the migrations on the first call.
let opened: Promise<InboxDatabase> | undefined;
function database(ctx: PaneHostContext): Promise<InboxDatabase> {
  opened ??= ctx.openDatabase<InboxSchema>(migrations);
  return opened;
}

async function loadEntries(db: InboxDatabase, id?: string): Promise<readonly Entry[]> {
  let query = db
    .selectFrom("entry")
    .selectAll()
    .orderBy("created_at", "desc")
    .orderBy("id", "desc");
  if (id !== undefined) query = query.where("id", "=", id);
  const rows = await query.execute();
  const links = await db.selectFrom("entry_tag").selectAll().execute();
  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    tagIds: links.filter((link) => link.entry_id === row.id).map((link) => link.tag_id),
  }));
}

async function setTags(
  trx: InboxDatabase,
  entryId: string,
  tagIds: readonly string[],
): Promise<void> {
  await trx.deleteFrom("entry_tag").where("entry_id", "=", entryId).execute();
  const unique = [...new Set(tagIds)];
  if (unique.length === 0) return;
  // A stale id (tag unknown) fails the foreign key and rolls the whole save back.
  await trx
    .insertInto("entry_tag")
    .values(unique.map((tag_id) => ({ entry_id: entryId, tag_id })))
    .execute();
}

async function oneEntry(db: InboxDatabase, id: string): Promise<Entry> {
  const [found] = await loadEntries(db, id);
  if (found === undefined) throw new Error(`No entry ${id}`);
  return found;
}

async function tagReport(db: InboxDatabase): Promise<TagReport> {
  const tags = await db
    .selectFrom("tag")
    .leftJoin("entry_tag", "entry_tag.tag_id", "tag.id")
    .leftJoin("entry", "entry.id", "entry_tag.entry_id")
    .select((eb) => [
      "tag.id as id",
      "tag.name as name",
      eb.fn.count<number>("entry_tag.entry_id").as("entries"),
      eb.fn.max("entry.created_at").as("lastUsedAt"),
    ])
    .groupBy(["tag.id", "tag.name"])
    .orderBy("entries", "desc")
    .orderBy(sql`tag.name COLLATE NOCASE`)
    .execute();
  const total = await db
    .selectFrom("entry")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  const untagged = await db
    .selectFrom("entry")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where((eb) =>
      eb.not(
        eb.exists(
          eb.selectFrom("entry_tag").select("entry_id").whereRef("entry_id", "=", "entry.id"),
        ),
      ),
    )
    .executeTakeFirstOrThrow();
  return {
    totalEntries: Number(total.n),
    untaggedEntries: Number(untagged.n),
    tags: tags.map((row) => ({ ...row, entries: Number(row.entries) })),
  };
}

export default defineServerPane({
  methods: {
    listEntries: async (_params, ctx) => loadEntries(await database(ctx)),

    createEntry: method(createEntryParams, async ({ body, tagIds }, ctx) => {
      const db = await database(ctx);
      const id = randomUUID();
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto("entry")
          .values({ id, body, created_at: now, updated_at: now })
          .execute();
        await setTags(trx, id, tagIds);
      });
      ctx.publish("inbox.changed", {});
      return oneEntry(db, id);
    }),

    updateEntry: method(updateEntryParams, async ({ id, body, tagIds }, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute(async (trx) => {
        const result = await trx
          .updateTable("entry")
          .set({ body, updated_at: new Date().toISOString() })
          .where("id", "=", id)
          .executeTakeFirst();
        if (result.numUpdatedRows === 0n) throw new Error(`No entry ${id}`);
        await setTags(trx, id, tagIds);
      });
      ctx.publish("inbox.changed", {});
      return oneEntry(db, id);
    }),

    removeEntry: method(removeEntryParams, async ({ id }, ctx) => {
      const db = await database(ctx);
      const removed = await oneEntry(db, id);
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom("entry_tag").where("entry_id", "=", id).execute();
        await trx.deleteFrom("entry").where("id", "=", id).execute();
      });
      ctx.publish("inbox.changed", {});
      return removed;
    }),

    // The undo of a delete: the same id, dates and archive state; tags deleted meanwhile are dropped.
    restoreEntry: method(restoreEntryParams, async (entry, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto("entry")
          .values({
            id: entry.id,
            body: entry.body,
            created_at: entry.createdAt,
            updated_at: entry.updatedAt,
            archived_at: entry.archivedAt,
          })
          .execute();
        const known = await trx.selectFrom("tag").select("id").execute();
        const ids = new Set(known.map((tag) => tag.id));
        await setTags(
          trx,
          entry.id,
          entry.tagIds.filter((tagId) => ids.has(tagId)),
        );
      });
      ctx.publish("inbox.changed", {});
      return oneEntry(db, entry.id);
    }),

    archiveEntry: method(archiveEntryParams, async ({ id, archived }, ctx) => {
      const db = await database(ctx);
      await db
        .updateTable("entry")
        .set({ archived_at: archived ? new Date().toISOString() : null })
        .where("id", "=", id)
        .execute();
      ctx.publish("inbox.changed", {});
      return oneEntry(db, id);
    }),

    listTags: async (_params, ctx): Promise<readonly Tag[]> =>
      (await database(ctx))
        .selectFrom("tag")
        .select(["id", "name"])
        .orderBy(sql`name COLLATE NOCASE`)
        .execute(),

    createTag: method(createTagParams, async ({ name }, ctx): Promise<Tag> => {
      const db = await database(ctx);
      const existing = await db
        .selectFrom("tag")
        .select(["id", "name"])
        .where(sql<boolean>`name = ${name} COLLATE NOCASE`)
        .executeTakeFirst();
      if (existing !== undefined) return existing;
      const tag = { id: randomUUID(), name };
      await db
        .insertInto("tag")
        .values({ ...tag, created_at: new Date().toISOString() })
        .execute();
      ctx.publish("inbox.changed", {});
      return tag;
    }),

    tagReport: async (_params, ctx) => tagReport(await database(ctx)),
  },
});
