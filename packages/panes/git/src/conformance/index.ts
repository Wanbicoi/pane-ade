import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConformanceSuite } from "@pane-ade/sdk/server";
import {
  GIT_CONTRACT,
  type GitService,
  type GitSyncStatus,
  gitSyncStatusSchema,
} from "../shared/contract/index.ts";

interface Fixture {
  plain: string;
  repo: string;
}

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-C", cwd, ...args], { env, stdio: "ignore" });
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// @unit git.conformance-suite Behavioral checks every git provider must pass
// Runs against the built-in in `bun test` and against a user
// replacement through `pane-ade check-contract git`.
/** @public Checked by `pane-ade check-contract git`. */
export const gitConformance: ConformanceSuite<GitService, Fixture> = {
  contract: GIT_CONTRACT,
  async fixture() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-git-conformance-")));
    const plain = join(root, "plain");
    const repo = join(root, "repo");
    mkdirSync(plain);
    mkdirSync(repo);
    git(repo, "init", "-q", "-b", "main");
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "init");
    return {
      value: { plain, repo },
      cleanup: async () => rmSync(root, { recursive: true, force: true }),
    };
  },
  checks: [
    {
      name: "implements every method the contract declares",
      async run(service) {
        for (const method of Object.keys(GIT_CONTRACT.methods)) {
          if (typeof Reflect.get(service, method) !== "function") {
            throw new Error(`missing method ${method}`);
          }
        }
      },
    },
    {
      name: "a directory outside a repository reports repo: false",
      async run(service, { plain }) {
        const result = await service.listChanges("local", plain, 100);
        expectEqual(result.repo, false, "repo");
        expectEqual(result.changes, [], "changes");
        const status = await service.fetchStatus("local", plain, { fetch: false });
        expectEqual(status.repo, false, "sync repo");
        expectEqual(status.branch, null, "sync branch");
      },
    },
    {
      name: "a repository reports its branch and no upstream divergence",
      async run(service, { repo }) {
        const status: GitSyncStatus = gitSyncStatusSchema.parse(
          await service.fetchStatus("local", repo, { fetch: false }),
        );
        expectEqual(
          {
            repo: status.repo,
            branch: status.branch,
            upstream: status.upstream,
            ahead: status.ahead,
            behind: status.behind,
            error: status.error,
          },
          {
            repo: true,
            branch: "main",
            upstream: null,
            ahead: null,
            behind: null,
            error: null,
          },
          "branch status",
        );
      },
    },
    {
      name: "a clean repository has no changes",
      async run(service, { repo }) {
        const result = await service.listChanges("local", repo, 100);
        expectEqual(result.repo, true, "repo");
        expectEqual(result.changes, [], "changes");
      },
    },
    {
      name: "modified and untracked files are reported with their status",
      async run(service, { repo }) {
        writeFileSync(join(repo, "a.txt"), "two\n");
        writeFileSync(join(repo, "b.txt"), "new\n");
        const result = await service.listChanges("local", repo, 100);
        const byPath = Object.fromEntries(result.changes.map((c) => [c.path, c.status]));
        expectEqual(byPath, { "a.txt": "modified", "b.txt": "untracked" }, "statuses");
      },
    },
    {
      name: "the change list is truncated at max and says so",
      async run(service, { repo }) {
        writeFileSync(join(repo, "b.txt"), "1");
        writeFileSync(join(repo, "c.txt"), "2");
        const result = await service.listChanges("local", repo, 1);
        expectEqual(result.changes.length, 1, "returned changes");
        expectEqual(result.truncated, true, "truncated");
      },
    },
    {
      name: "a file diff has HEAD content as base and the working tree as current",
      async run(service, { repo }) {
        writeFileSync(join(repo, "a.txt"), "two\n");
        const diff = await service.readFileDiff("local", repo, join(repo, "a.txt"));
        expectEqual([diff.status, diff.base, diff.current], ["ok", "one\n", "two\n"], "diff");
      },
    },
    {
      name: "a file patch is the unified diff of the working tree against HEAD",
      async run(service, { repo }) {
        writeFileSync(join(repo, "a.txt"), "two\n");
        const patch = await service.readFilePatch("local", repo, join(repo, "a.txt"), {});
        expectEqual(patch.status, "ok", "patch status");
        if (!patch.patch.includes("-one\n+two\n")) {
          throw new Error(`patch lacks the change: ${JSON.stringify(patch.patch)}`);
        }
      },
    },
    {
      name: "a change list counts the lines a file adds and deletes",
      async run(service, { repo }) {
        writeFileSync(join(repo, "a.txt"), "two\n");
        const result = await service.listChanges("local", repo, 100);
        const change = result.changes.find((candidate) => candidate.path === "a.txt");
        expectEqual(change?.stats, { added: 1, deleted: 1 }, "stats");
      },
    },
  ],
};
