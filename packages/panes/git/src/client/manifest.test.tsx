import { afterEach, describe, expect, mock, test } from "bun:test";
import type { Pane } from "@pane-ade/sdk";
import type { Opener, OpenRequest, ResolvedOpenTarget } from "@pane-ade/sdk/client";

let openPanes: Pane[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  reportError: () => {},
  trpcMutate: () => Promise.resolve({ id: "p_new" }),
  trpcSend: () => {},
  clientState: () => ({
    panes: openPanes,
    focusedPaneId: null,
    surfaces: { w1: { id: "w1", kind: "workspace", root: null } },
  }),
  workbench: { focusPane: () => {} },
}));

const { gitClientManifest } = await import("./index.tsx");

let opener: Opener | undefined;

gitClientManifest.activate?.({
  registerOpener: (registered: Opener) => {
    opener = registered;
  },
} as never);

const target: ResolvedOpenTarget = { kind: "file", path: "/w/src/a.ts", workspaceId: "w1" };

function claim(data: unknown) {
  if (!opener) throw new Error("git did not register an opener");
  const request: OpenRequest = {
    target: { kind: "file", path: "/w/src/a.ts" },
    view: { id: "diff", data },
  };
  return opener.open(target, request);
}

function diffPane(config: unknown): Pane {
  return {
    id: "p_diff",
    surfaceId: "w1",
    type: "diff",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("git diff opener", () => {
  test("claims file opens that ask for the diff view", () => {
    expect(opener?.kinds).toEqual(["file"]);
    expect(opener?.view).toBe("diff");
  });

  test("asks for a diff pane on the workspace and relative path in the view data", () => {
    expect(claim({ workspaceId: "w1", path: "src/a.ts" })).toMatchObject({
      type: "diff",
      config: { workspaceId: "w1", path: "src/a.ts" },
    });
  });

  test("recognizes a diff pane that shows the same file, and no other", () => {
    const { isSame } = claim({ workspaceId: "w1", path: "src/a.ts" });
    expect(isSame?.(diffPane({ workspaceId: "w1", path: "src/a.ts" }))).toBe(true);
    expect(isSame?.(diffPane({ workspaceId: "w1", path: "src/b.ts" }))).toBe(false);
    expect(isSame?.(diffPane({ workspaceId: "w2", path: "src/a.ts" }))).toBe(false);
  });

  test("carries the range into the diff pane's config", () => {
    expect(claim({ workspaceId: "w1", path: "src/a.ts", range: "main...HEAD" }).config).toEqual({
      workspaceId: "w1",
      path: "src/a.ts",
      range: "main...HEAD",
    });
  });

  test("the same file under another range is another diff", () => {
    const { isSame } = claim({ workspaceId: "w1", path: "src/a.ts", range: "main" });
    expect(isSame?.(diffPane({ workspaceId: "w1", path: "src/a.ts", range: "main" }))).toBe(true);
    expect(isSame?.(diffPane({ workspaceId: "w1", path: "src/a.ts" }))).toBe(false);
  });

  test("carries the root into the diff pane's config, and the same file in another root is another diff", () => {
    const asked = { workspaceId: "w1", root: "/w/tree", path: "src/a.ts" };
    expect(claim(asked).config).toEqual(asked);
    const { isSame } = claim(asked);
    expect(isSame?.(diffPane(asked))).toBe(true);
    expect(isSame?.(diffPane({ workspaceId: "w1", path: "src/a.ts" }))).toBe(false);
  });

  describe("when a review is open on the range", () => {
    const review = (config: unknown): Pane => ({
      ...diffPane(config),
      id: "p_review",
      type: "review",
    });
    const request = { workspaceId: "w1", path: "src/a.ts", range: "main...HEAD" };

    afterEach(() => {
      openPanes = [];
    });

    test("shows the file there, by asking the review to scroll to it", () => {
      openPanes = [review({ workspaceId: "w1", range: "main...HEAD" })];

      const spec = claim(request);

      expect(spec).toMatchObject({
        type: "review",
        config: { workspaceId: "w1", range: "main...HEAD", focus: "src/a.ts" },
      });
    });

    test("recognizes that review whichever file it is scrolled to", () => {
      const scrolled = review({ workspaceId: "w1", range: "main...HEAD", focus: "src/z.ts" });
      openPanes = [scrolled];

      const { isSame } = claim(request);

      expect(isSame?.(scrolled)).toBe(true);
    });

    test("shows the file in a review of the same root, and opens a diff for another root", () => {
      openPanes = [review({ workspaceId: "w1", root: "/w/tree", range: "main...HEAD" })];

      expect(claim({ ...request, root: "/w/tree" })).toMatchObject({
        type: "review",
        config: { root: "/w/tree", focus: "src/a.ts" },
      });
      expect(claim(request).type).toBe("diff");
    });

    test("opens a one-file diff when the open review is on another range", () => {
      openPanes = [review({ workspaceId: "w1", range: "main..HEAD" })];

      expect(claim(request).type).toBe("diff");
    });

    test("opens a one-file diff when the request has no range, whatever is open", () => {
      openPanes = [review({ workspaceId: "w1", range: "main...HEAD" })];

      expect(claim({ workspaceId: "w1", path: "src/a.ts" }).type).toBe("diff");
    });
  });

  test("lets any diff pane be retargeted: diffs are read-only", () => {
    expect(claim({ workspaceId: "w1", path: "src/a.ts" }).canReplace).toBeUndefined();
  });

  test("refuses a view without a workspace and a path", () => {
    expect(() => claim({ path: "src/a.ts" })).toThrow("a diff view needs a workspace and a path");
    expect(() => claim(undefined)).toThrow("a diff view needs a workspace and a path");
  });
});
