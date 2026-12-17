import { describe, expect, test } from "bun:test";
import {
  bumpSatisfied,
  declarationKey,
  diffSurface,
  parseSnapshot,
  renderSnapshot,
  requiredBump,
  snapshotFileName,
  surfaceKey,
} from "./pane-api-diff.ts";

const sdk = (name: string) => surfaceKey("@pane-ade/sdk", name);

describe("the pane API snapshot files", () => {
  const snapshot = {
    contract: { major: 1, minor: 2 },
    format: 2,
    surface: {
      [sdk("a")]: "declare const a: string;",
      [sdk("Props")]: "interface Props {\n  size?: number;\n}",
      [declarationKey("@pane-ade/sdk", "src/a.ts#Size")]: "type Size = number;",
      [surfaceKey("@pane-ade/ui", "Button")]: "declare function Button(p: Props): void;",
    },
  };

  test("are one text per entry point, and read back as the snapshot they were written from", () => {
    const files = renderSnapshot(snapshot);
    expect(Object.keys(files).sort()).toEqual(["@pane-ade/sdk", "@pane-ade/ui"]);
    expect(parseSnapshot(Object.values(files))).toEqual(snapshot);
  });

  test("write an export and a declaration it names in separate sections of its file", () => {
    const text = renderSnapshot(snapshot)["@pane-ade/sdk"] ?? "";
    expect(text.indexOf("## Exports")).toBeLessThan(text.indexOf("### Props"));
    expect(text.indexOf("### Props")).toBeLessThan(text.indexOf("## Declarations they use"));
    expect(text.indexOf("## Declarations they use")).toBeLessThan(
      text.indexOf("### src/a.ts#Size"),
    );
  });

  test("name a file after the import path", () => {
    expect(snapshotFileName("@pane-ade/sdk")).toBe("sdk.md");
    expect(snapshotFileName("@pane-ade/sdk/client")).toBe("sdk-client.md");
    expect(snapshotFileName("@pane-ade/ui")).toBe("ui.md");
  });

  test("are not a snapshot without the contract and format line", () => {
    expect(parseSnapshot(["# @pane-ade/sdk\n"])).toBeNull();
  });
});

describe("the change between two snapshots", () => {
  const before = { [sdk("a")]: "a1", [sdk("b")]: "b1", [sdk("c")]: "c1" };

  test("names what was removed, changed and added", () => {
    const after = { [sdk("a")]: "a1", [sdk("b")]: "b2", [sdk("d")]: "d1" };
    expect(diffSurface(before, after)).toEqual({
      removed: [sdk("c")],
      changed: [sdk("b")],
      extended: [],
      added: [sdk("d")],
    });
  });

  test("an unchanged surface needs no bump", () => {
    expect(requiredBump(diffSurface(before, before))).toBeNull();
  });

  test("an addition needs a minor bump, a removal or a change a major one", () => {
    expect(requiredBump(diffSurface(before, { ...before, [sdk("d")]: "d1" }))).toBe("minor");
    expect(requiredBump(diffSurface(before, { ...before, [sdk("b")]: "b2" }))).toBe("major");
    const { [sdk("c")]: _gone, ...rest } = before;
    expect(requiredBump(diffSurface(before, rest))).toBe("major");
  });
});

describe("the change a declaration with an optional addition makes", () => {
  const props = (...members: string[]) => `export interface Props {\n${members.join("\n")}\n}`;
  const before = { [sdk("Props")]: props("a: string;") };

  test("is extended, and needs only a minor bump", () => {
    const change = diffSurface(before, { [sdk("Props")]: props("a: string;", "b?: number;") });
    expect(change).toEqual({ removed: [], changed: [], extended: [sdk("Props")], added: [] });
    expect(requiredBump(change)).toBe("minor");
  });

  test("is not a change when only a comment on the declaration moved", () => {
    const same = { [sdk("Props")]: `${props("a: string;")}\n// uses x#Y` };
    expect(diffSurface(before, same)).toEqual({
      removed: [],
      changed: [],
      extended: [],
      added: [],
    });
  });

  test("still needs a major bump with a required member beside it", () => {
    const after = { [sdk("Props")]: props("a: string;", "b?: number;", "c: number;") };
    expect(requiredBump(diffSurface(before, after))).toBe("major");
  });
});

describe("whether a version is far enough past another", () => {
  const then = { major: 1, minor: 2 };

  test("nothing to bump is always satisfied", () => {
    expect(bumpSatisfied(then, then, null)).toBe(true);
  });

  test("a minor bump satisfies a minor need, and a major bump satisfies either", () => {
    expect(bumpSatisfied(then, { major: 1, minor: 3 }, "minor")).toBe(true);
    expect(bumpSatisfied(then, { major: 2, minor: 0 }, "minor")).toBe(true);
    expect(bumpSatisfied(then, { major: 2, minor: 0 }, "major")).toBe(true);
  });

  test("the same version, or a minor bump against a major need, is not enough", () => {
    expect(bumpSatisfied(then, then, "minor")).toBe(false);
    expect(bumpSatisfied(then, { major: 1, minor: 3 }, "major")).toBe(false);
    expect(bumpSatisfied(then, { major: 0, minor: 9 }, "minor")).toBe(false);
  });
});
