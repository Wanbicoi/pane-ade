import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { addLogSink, LOG_LEVELS, type LogEntry } from "@pane-ade/core/logger";
import { dirname, join, resolve } from "pathe";
import { z } from "zod";

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

const LOG_FILE_NAME = "diagnostics.log";

export function diagnosticsLogPath(configDir: string): string {
  return join(configDir, LOG_FILE_NAME);
}

/** @public Read by the tests: one line of the file as a reader sees it, the four keys and its fields. */
export const logLineSchema = z.looseObject({
  time: z.string(),
  level: z.enum(LOG_LEVELS),
  ns: z.string(),
  message: z.string(),
});

interface LogFile {
  readonly path: string;
  write(entry: LogEntry): void;
  setMaxBytes(maxBytes: number): void;
}

// NOTE: One writer per file for the whole process, so that the server and the loader count one size
// and rotate once.
const open = new Map<string, LogFile>();

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

// @unit loader.open-log-file Open the JSON-lines log file at a path, one writer per path
// A line is `{time, level, ns, message, ...fields}`; the fields come first so none of them can
// replace the four keys. A file past its size moves to `<path>.1` (the one older file kept)
// and a new one starts, counted in bytes and re-measured when the file was deleted under it.
// A path that cannot be written stops the writes, never the app.
export function openLogFile(path: string, maxBytes = DEFAULT_MAX_BYTES): LogFile {
  const key = resolve(path);
  const existing = open.get(key);
  if (existing) {
    existing.setMaxBytes(maxBytes);
    return existing;
  }
  let limit = maxBytes;
  let size = sizeOf(key);
  let writable = true;
  const file: LogFile = {
    path: key,
    setMaxBytes: (next) => {
      limit = next;
    },
    write({ time, level, ns, message, fields }) {
      if (!writable) return;
      let line: string;
      try {
        line = `${JSON.stringify({ ...fields, time, level, ns, message })}\n`;
      } catch {
        line = `${JSON.stringify({ time, level, ns, message, fields: "unserializable" })}\n`;
      }
      const bytes = Buffer.byteLength(line);
      try {
        mkdirSync(dirname(key), { recursive: true });
        if (size > 0 && size + bytes > limit) {
          try {
            renameSync(key, `${key}.1`);
          } catch {}
          size = sizeOf(key);
        }
        appendFileSync(key, line);
        size += bytes;
      } catch {
        // NOTE: A read-only folder must not stop the app.
        writable = false;
      }
    },
  };
  open.set(key, file);
  return file;
}

// @unit loader.attach-log-file Send every logged line to the log file at a path
// Attached while panes load, before the server reads its config, so what the loader says about a
// pane that fails to load is in the file. The result stops it.
export function attachLogFile(path: string): () => void {
  const file = openLogFile(path);
  return addLogSink((entry) => file.write(entry));
}
