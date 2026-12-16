import { describe, expect, test } from "bun:test";
import {
  commitsSinceRelease,
  parseChangelog,
  parseCommit,
  renderChanges,
  renderEntry,
} from "./changelog.ts";

describe("parseCommit", () => {
  test("reads type, scope and description", () => {
    expect(parseCommit("feat(doctor): show the version")).toEqual({
      type: "feat",
      scope: "doctor",
      breaking: false,
      description: "show the version",
      migration: undefined,
    });
  });

  test("a BREAKING CHANGE footer marks it breaking and says how to migrate", () => {
    const commit = parseCommit(
      "feat(config): rename ui.theme\n\nWhy it changed.\n\nBREAKING CHANGE: rename ui.theme to\nui.themes in config.json\n\nRefs: #4",
    );
    expect(commit?.breaking).toBe(true);
    expect(commit?.migration).toBe("rename ui.theme to ui.themes in config.json");
  });

  test("marks a bang as breaking", () => {
    expect(parseCommit("fix!: drop the old config")?.breaking).toBe(true);
  });

  test("ignores a subject that is not conventional", () => {
    expect(parseCommit("Merge branch main")).toBeUndefined();
  });
});

// @unit core.render-changes-test A changelog groups what changed by kind and drops the rest
describe("renderChanges", () => {
  test("groups the listed types and drops the rest", () => {
    const body = renderChanges([
      "fix(a): one",
      "feat(b): two",
      "docs: three",
      "feat: four",
      "oops",
    ]);
    expect(body).toBe("### Features\n\n- **b:** two\n- four\n\n### Fixes\n\n- **a:** one");
  });

  test("lists breaking changes first", () => {
    const body = renderChanges(["feat!: new shape"]);
    expect(body.indexOf("Breaking changes")).toBeLessThan(body.indexOf("Features"));
  });

  test("puts the migration step under its breaking change", () => {
    const body = renderChanges([
      "fix(config)!: drop x\n\nBREAKING CHANGE: remove x from config.json",
    ]);
    expect(body).toStartWith(
      "### Breaking changes\n\n- **config:** drop x\n  Migrate: remove x from config.json",
    );
  });

  test("says so when nothing is listed", () => {
    expect(renderChanges(["chore: x"])).toBe("No listed changes.");
  });
});

const CHANGELOG = `# Changelog

Intro text.

## 0.3.0 - 2026-11-30

### Features

- **doctor:** show the version

## 0.2.0 - 2026-11-22

- first
`;

// @unit core.parse-changelog-test The changelog is read back the way it is written
describe("parseChangelog", () => {
  test("reads each release with its date and body", () => {
    expect(parseChangelog(CHANGELOG)).toEqual([
      {
        version: "0.3.0",
        date: "2026-11-30",
        body: "### Features\n\n- **doctor:** show the version",
      },
      { version: "0.2.0", date: "2026-11-22", body: "- first" },
    ]);
  });

  test("stops at the limit", () => {
    expect(parseChangelog(CHANGELOG, 1)).toHaveLength(1);
  });

  test("returns nothing for a file with no releases", () => {
    expect(parseChangelog("# Changelog\n")).toEqual([]);
  });

  test("reads back what renderEntry wrote", () => {
    const subjects = ["feat(a): one", "fix: two"];
    const entry = renderEntry({ version: "1.2.3", date: "2026-01-02", messages: subjects });
    expect(parseChangelog(entry)).toEqual([
      { version: "1.2.3", date: "2026-01-02", body: renderChanges(subjects) },
    ]);
  });
});

// @unit core.commits-since-release-test The unreleased commits are those after the newest release tag
describe("commitsSinceRelease", () => {
  const runner = (answers: Record<string, string | undefined>) => async (args: readonly string[]) =>
    answers[args[0] ?? ""];

  test("lists the commits after the newest tag", async () => {
    const result = await commitsSinceRelease(
      runner({ describe: "v0.2.0", log: "feat: a\n\nbody line\n\x1e\nfix: b\n\x1e\n" }),
    );
    expect(result).toEqual({ since: "v0.2.0", messages: ["feat: a\n\nbody line", "fix: b"] });
  });

  test("with no tag, lists the newest commits and says there is no tag", async () => {
    const result = await commitsSinceRelease(runner({ describe: undefined, log: "feat: a" }));
    expect(result).toEqual({ since: undefined, messages: ["feat: a"] });
  });

  test("asks for the range after the tag only when there is a tag", async () => {
    const asked: string[][] = [];
    await commitsSinceRelease(async (args) => {
      asked.push([...args]);
      return args[0] === "describe" ? "v1.0.0" : "";
    }, 5);
    expect(asked[1]).toEqual(["log", "--no-merges", "--format=%B%x1e", "-n5", "v1.0.0..HEAD"]);
  });

  test("lists nothing when the lookup fails", async () => {
    expect((await commitsSinceRelease(runner({}))).messages).toEqual([]);
  });
});
