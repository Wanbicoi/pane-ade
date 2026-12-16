import { describe, expect, test } from "bun:test";
import { CHANGELOG_HEADER, nextVersion, prependEntry, releaseNotes } from "./changelog.ts";

describe("nextVersion", () => {
  test("bumps each part and resets the lower ones", () => {
    expect(nextVersion("0.1.4", "patch")).toBe("0.1.5");
    expect(nextVersion("0.1.4", "minor")).toBe("0.2.0");
    expect(nextVersion("0.1.4", "major")).toBe("1.0.0");
  });

  test("takes an explicit version", () => {
    expect(nextVersion("0.1.0", "2.0.0")).toBe("2.0.0");
  });

  test("takes a pre-release version and bumps from its release part", () => {
    expect(nextVersion("0.1.0", "0.1.0-beta.1")).toBe("0.1.0-beta.1");
    expect(nextVersion("0.1.0-beta.1", "patch")).toBe("0.1.1");
  });

  test("refuses anything else", () => {
    expect(() => nextVersion("0.1.0", "big")).toThrow("expected patch");
  });
});

describe("prependEntry", () => {
  test("puts the newest entry above the older ones", () => {
    const first = prependEntry(CHANGELOG_HEADER, "## 0.2.0 - d\n");
    const second = prependEntry(first, "## 0.3.0 - d\n");
    expect(second.indexOf("## 0.3.0")).toBeLessThan(second.indexOf("## 0.2.0"));
  });

  test("keeps the header on top", () => {
    expect(prependEntry(CHANGELOG_HEADER, "## 0.2.0 - d\n").startsWith("# Changelog")).toBe(true);
  });
});

describe("releaseNotes", () => {
  const changelog = `${CHANGELOG_HEADER}\n## 0.2.0 - 2026-12-16\n\n### Fixes\n\n- two\n\n## 0.1.0 - 2026-12-01\n\n- one\n`;

  test("is the body of that version's entry", () => {
    expect(releaseNotes(changelog, "0.2.0")).toBe("### Fixes\n\n- two\n");
  });

  test("fails when the changelog has no entry for the version", () => {
    expect(() => releaseNotes(changelog, "0.3.0")).toThrow("no entry for 0.3.0");
  });
});
