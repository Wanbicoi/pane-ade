import { describe, expect, test } from "bun:test";
import type { CommandRunner } from "@pane-ade/sdk/server";
import { cloneShallow, git, normalizeSource, refuseOptionLike } from "./git.ts";

interface Call {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
}

function fakeRunner(results: { stdout?: string; stderr?: string; exitCode?: number }[] = []): {
  runner: CommandRunner;
  calls: Call[];
} {
  const calls: Call[] = [];
  let index = 0;
  return {
    calls,
    runner: {
      run(command, args, options) {
        calls.push({
          command,
          args,
          ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
          ...(options?.env === undefined ? {} : { env: options.env }),
        });
        const result = results[index++] ?? {};
        return {
          stdout: result.stdout ?? "",
          stderr: result.stderr ?? "",
          exitCode: result.exitCode ?? 0,
        };
      },
      spawn() {
        throw new Error("git never starts a long-lived process");
      },
    },
  };
}

describe("market git commands", () => {
  test("runs git with hooks disabled, no prompts and the caller's cwd", () => {
    const { runner, calls } = fakeRunner([{ stdout: "  abc123\n" }]);
    expect(git(runner, ["rev-parse", "HEAD"], "/repo")).toBe("abc123");
    expect(calls).toEqual([
      {
        command: "git",
        args: [
          "-c",
          "protocol.ext.allow=never",
          "-c",
          "core.hooksPath=/dev/null",
          "rev-parse",
          "HEAD",
        ],
        cwd: "/repo",
        env: { GIT_TERMINAL_PROMPT: "0" },
      },
    ]);
  });

  test("a failing command reports the first argument and git's stderr", () => {
    const { runner } = fakeRunner([{ stderr: "fatal: bad revision\n", exitCode: 128 }]);
    expect(() => git(runner, ["fetch", "origin"], "/repo")).toThrow(
      "git fetch failed: fatal: bad revision",
    );
  });

  test("a shallow clone is two commands through the same runner", () => {
    const { runner, calls } = fakeRunner([{}, { stdout: "deadbeef\n" }]);
    expect(cloneShallow(runner, "https://example.invalid/notes.git", "main", "/into")).toBe(
      "deadbeef",
    );
    expect(calls.map((call) => call.args.slice(4))).toEqual([
      [
        "clone",
        "--depth",
        "1",
        "--no-tags",
        "--single-branch",
        "--branch",
        "main",
        "--",
        "https://example.invalid/notes.git",
        "/into",
      ],
      ["rev-parse", "HEAD"],
    ]);
  });

  test("a repository, ref or source that looks like an option is refused", () => {
    const { runner } = fakeRunner();
    expect(() => cloneShallow(runner, "--upload-pack=evil", null, "/into")).toThrow(
      'must not start with "-"',
    );
    expect(() => cloneShallow(runner, "repo", "--evil", "/into")).toThrow(
      'must not start with "-"',
    );
    expect(() => refuseOptionLike("-x", "source")).toThrow('source must not start with "-"');
    expect(normalizeSource("https://example.invalid/x")).toBe("https://example.invalid/x");
  });
});
