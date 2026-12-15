import { errorMessage, isAbsentError, PaneAdeError, resolveWirePath } from "@pane-ade/sdk";
import type { TaskSource } from "../shared/config.ts";
import type { TaskEntry, TaskSourceResult } from "../shared/types.ts";

/** The host members a list command needs: a stat, a listing and a command run. A real host has them. */
export interface ListHost {
  readonly fs: {
    stat(path: string): Promise<unknown>;
    readdir(path: string): Promise<readonly { readonly name: string }[]>;
  };
  readonly exec: {
    run(
      command: string,
      args: readonly string[],
      options: { cwd: string; timeoutMs: number },
    ): Promise<{ exitCode: number | null; stdout: string; stderr: string }>;
  };
}

const MAX_TASKS = 500;
const MAX_NAME = 200;
const MAX_OUTPUT_BYTES = 1_000_000;

/** @public A task name is one printable line: it ends up inside a shell command. Exercised by the tests. */
export function isUsableTaskName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_NAME && !/[\n\r\0]/.test(name);
}

/** @public Single-quote `value` for a POSIX shell. Exercised by the tests. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function renderRun(template: string, task: string): string {
  if (!isUsableTaskName(task)) throw new PaneAdeError("unusable task name");
  return template.replaceAll("{task}", () => shellQuote(task));
}

// Without `parse` each non-empty line is a name and text after the
// first tab its description. With `parse` the regex runs on every line: group
// 1 is the name, group 2 the description, and lines that do not match are
// dropped. Names repeat once, keep their first description and cap at 500.
/** @public Exercised by the tests. */
export function parseTasks(output: string, parse?: string): TaskEntry[] {
  const pattern = parse === undefined ? undefined : new RegExp(parse);
  const seen = new Set<string>();
  const tasks: TaskEntry[] = [];
  for (const rawLine of output.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    let name: string | undefined;
    let detail: string | undefined;
    if (pattern === undefined) {
      const tab = line.indexOf("\t");
      name = (tab === -1 ? line : line.slice(0, tab)).trim();
      detail = tab === -1 ? undefined : line.slice(tab + 1).trim();
    } else {
      const match = pattern.exec(line);
      name = match?.[1]?.trim();
      detail = match?.[2]?.trim();
    }
    if (name === undefined || !isUsableTaskName(name) || seen.has(name)) continue;
    seen.add(name);
    tasks.push(detail === undefined || detail === "" ? { name } : { name, detail });
    if (tasks.length >= MAX_TASKS) break;
  }
  return tasks;
}

// The config schema already refuses an absolute path and a `..`
// segment, so this only resolves. The run path re-checks the answer through
// the kernel guard, which also catches a symlink that leaves the workspace.
export function sourceCwd(root: string, source: TaskSource): string {
  return resolveWirePath(root, source.cwd ?? ".");
}

// `detect` is a file or a glob in its last path segment (`package.json`,
// `*.csproj`, `src/*.csproj`), looked for on the workspace's host.
/** @public True when the source applies to `cwd`: no `detect`, or a file or glob that matches. */
export async function sourceApplies(
  host: ListHost,
  source: TaskSource,
  cwd: string,
): Promise<boolean> {
  if (source.detect === undefined) return true;
  const target = resolveWirePath(cwd, source.detect);
  try {
    await host.fs.stat(target);
    return true;
  } catch (error) {
    // Not a file that exists: it may be a glob. A host that fails is not "does not apply".
    if (!isAbsentError(error)) throw error;
  }
  let names: readonly { name: string }[];
  try {
    names = await host.fs.readdir(resolveWirePath(target, ".."));
  } catch (error) {
    if (isAbsentError(error)) return false;
    throw error;
  }
  const glob = new Bun.Glob(target.slice(target.lastIndexOf("/") + 1));
  return names.some((entry) => glob.match(entry.name));
}

// Returns undefined when the source does not apply to the workspace.
// A command that fails, times out or prints too much yields a result with
// `error` and no tasks, so one broken source never hides the others. The
// command runs on the workspace's host, in a POSIX shell.
export async function listSource(
  host: ListHost,
  source: TaskSource,
  root: string,
): Promise<TaskSourceResult | undefined> {
  const cwd = sourceCwd(root, source);
  if (!(await sourceApplies(host, source, cwd))) return undefined;
  try {
    const result = await host.exec.run("sh", ["-c", source.list], {
      cwd,
      timeoutMs: source.timeoutMs,
    });
    if (result.exitCode === null) {
      return failed(source, `list timed out after ${source.timeoutMs} ms`);
    }
    if (result.stdout.length > MAX_OUTPUT_BYTES) return failed(source, "list output is too large");
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim().split("\n")[0] ?? "";
      return failed(source, detail === "" ? `list exited with ${result.exitCode}` : detail);
    }
    return { source: source.name, tasks: parseTasks(result.stdout, source.parse) };
  } catch (error) {
    return failed(source, errorMessage(error));
  }
}

function failed(source: TaskSource, error: string): TaskSourceResult {
  return { source: source.name, tasks: [], error };
}
