import { describe, expect, test } from "bun:test";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { satisfyRequires } from "./requires.ts";

function pane(id: string, requires?: string[]): ClientManifest {
  return {
    id,
    version: "0.0.0",
    contract: { major: 1, minor: 0 },
    ...(requires ? { requires } : {}),
  };
}

describe("satisfyRequires", () => {
  test("keeps panes whose requirements are present", () => {
    const { active, dropped } = satisfyRequires([pane("a"), pane("b", ["a"])]);
    expect(active.map((m) => m.id)).toEqual(["a", "b"]);
    expect(dropped).toEqual([]);
  });

  test("drops a pane whose requirement is missing and says which", () => {
    const { active, dropped } = satisfyRequires([pane("b", ["a", "c"]), pane("c")]);
    expect(active.map((m) => m.id)).toEqual(["c"]);
    expect(dropped).toEqual([{ id: "b", missing: ["a"] }]);
  });

  test("dropping one pane drops the panes that require it", () => {
    const { active, dropped } = satisfyRequires([
      pane("a", ["gone"]),
      pane("b", ["a"]),
      pane("c", ["b"]),
      pane("d"),
    ]);
    expect(active.map((m) => m.id)).toEqual(["d"]);
    expect(dropped.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
  });

  test("a user pane taking a slot satisfies the requirement", () => {
    const { active } = satisfyRequires([pane("mine"), pane("b", ["editor"])], new Set(["editor"]));
    expect(active.map((m) => m.id)).toEqual(["mine", "b"]);
  });

  test("a cycle of requirements that exist is kept", () => {
    const { active } = satisfyRequires([pane("a", ["b"]), pane("b", ["a"])]);
    expect(active.map((m) => m.id)).toEqual(["a", "b"]);
  });
});
