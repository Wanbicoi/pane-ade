import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * NOTE: A pane's session, and the host that made it. An agent keeps its conversations where it
 * runs (a user's own folder on one machine), so a session can only be continued on the
 * host it was started on.
 */
export interface SessionRecord {
  sessionId: string;
  host: string;
  /** The title the agent gave the session, shown again until the agent names it anew. */
  title?: string;
}

export interface SessionStore {
  get(paneId: string): Promise<SessionRecord | undefined>;
  set(paneId: string, record: SessionRecord): Promise<void>;
  delete(paneId: string): Promise<void>;
}

type Log = (level: "info" | "warn" | "error", message: string) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * NOTE: A file that is not there is an empty store. A file that cannot be read for another
 * reason is an error the caller sees. A file that is not a record of sessions is moved
 * aside (`<file>.corrupt`) and reported, so the next write cannot destroy what is in it.
 * An entry that is not a session with a host is left out.
 */
async function readAll(file: string, log: Log): Promise<Record<string, SessionRecord>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return {};
    throw error;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) throw new Error("not an object");
    const records: Record<string, SessionRecord> = {};
    for (const [paneId, value] of Object.entries(parsed)) {
      if (isRecord(value)) {
        const { sessionId, host, title } = value;
        if (typeof sessionId === "string" && typeof host === "string") {
          records[paneId] = {
            sessionId,
            host,
            ...(typeof title === "string" && title !== "" ? { title } : {}),
          };
        }
      }
    }
    return records;
  } catch (error) {
    log("warn", `acp: ${file} is unreadable (${String(error)}); moved to ${file}.corrupt`);
    await rename(file, `${file}.corrupt`);
    return {};
  }
}

// @unit acp.session-store Remember each pane's agent session, its host and its title in the pane's data directory
// Writes are chained so two panes saving at once cannot lose each other's id.
export function createSessionStore(file: string, log: Log): SessionStore {
  let queue: Promise<unknown> = Promise.resolve();
  const change = (
    apply: (all: Readonly<Record<string, SessionRecord>>) => Record<string, SessionRecord>,
  ): Promise<void> => {
    const run = queue.then(async () => {
      const all = apply(await readAll(file, log));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(all));
      await rename(`${file}.tmp`, file);
    });
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    async get(paneId) {
      await queue;
      return (await readAll(file, log))[paneId];
    },
    set: (paneId, record) => change((all) => ({ ...all, [paneId]: record })),
    delete: (paneId) =>
      change((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== paneId))),
  };
}
