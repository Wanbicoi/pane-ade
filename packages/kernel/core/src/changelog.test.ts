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
    });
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
    const entry = renderEntry({ version: "1.2.3", date: "2026-01-02", subjects });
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
      runner({ describe: "v0.2.0", log: "feat: a\nfix: b\n" }),
    );
    expect(result).toEqual({ since: "v0.2.0", subjects: ["feat: a", "fix: b"] });
  });

  test("with no tag, lists the newest commits and says there is no tag", async () => {
    const result = await commitsSinceRelease(runner({ describe: undefined, log: "feat: a" }));
    expect(result).toEqual({ since: undefined, subjects: ["feat: a"] });
  });

  test("asks for the range after the tag only when there is a tag", async () => {
    const asked: string[][] = [];
    await commitsSinceRelease(async (args) => {
      asked.push([...args]);
      return args[0] === "describe" ? "v1.0.0" : "";
    }, 5);
    expect(asked[1]).toEqual(["log", "--no-merges", "--format=%s", "-n5", "v1.0.0..HEAD"]);
  });

  test("lists nothing when the lookup fails", async () => {
    expect((await commitsSinceRelease(runner({}))).subjects).toEqual([]);
  });
});
