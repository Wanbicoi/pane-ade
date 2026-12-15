/// <reference types="bun" />
import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Pane } from "@pane-ade/sdk";
import type { Opener, OpenRequest, ResolvedOpenTarget } from "@pane-ade/sdk/client";

const opened: OpenRequest[] = [];
const picks: { paneType: string; extensions?: readonly string[] }[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  trpcMutate: () => Promise.resolve({ id: "p_new" }),
  trpcSend: () => {},
  reportError: () => {},
  // NOTE: The real parser is tested in @pane-ade/ui; this reads `path` and `path:line`.
  parseFileLink: (raw: string) => {
    const match = /^(.*?):(\d+)$/.exec(raw);
    return match ? { path: match[1], line: Number(match[2]) } : { path: raw };
  },
  clientState: () => ({ panes: [], focusedPaneId: null }),
  openPickedFile: (paneType: string, extensions?: readonly string[]) => {
    picks.push({ paneType, ...(extensions ? { extensions } : {}) });
    return Promise.resolve();
  },
  workbench: {
    focusPane: () => {},
    open: (request: OpenRequest) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    },
  },
}));

const { editorClientManifest } = await import("./index.tsx");
const { saveDraft, dropDraft } = await import("./drafts.ts");

const openers: Opener[] = [];

editorClientManifest.activate?.({
  registerOpener: (opener: Opener) => {
    openers.push(opener);
  },
  onPanesChanged: () => () => {},
  onPaneRemoved: () => () => {},
} as never);

const editorOpener = openers.find(
  (opener) => opener.view === undefined && opener.match === undefined,
);
const editorViewOpener = openers.find((opener) => opener.view === "editor");
const markdownDefaultOpener = openers.find(
  (opener) => opener.view === undefined && opener.match !== undefined,
);
const markdownOpener = openers.find((opener) => opener.view === "preview");

function file(path: string, extra: { line?: number; col?: number } = {}): ResolvedOpenTarget {
  return { kind: "file", path, workspaceId: "w1", ...extra };
}

function claim(
  opener: Opener | undefined,
  path: string,
  extra: { line?: number; col?: number } = {},
) {
  if (!opener) throw new Error("the editor pane registered no such opener");
  return opener.open(file(path, extra), { target: { kind: "file", path } });
}

function pane(id: string, type: string, config: unknown): Pane {
  return {
    id,
    surfaceId: "w1",
    type,
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

beforeEach(() => {
  opened.length = 0;
  picks.length = 0;
});

describe("editor opener", () => {
  test("claims every file that no view-specific opener asks for", () => {
    expect(editorOpener?.kinds).toEqual(["file"]);
    expect(editorOpener?.match).toBeUndefined();
  });

  test("asks for an editor pane on the file with its position", () => {
    expect(claim(editorOpener, "/w/src/a.ts", { line: 3, col: 4 })).toMatchObject({
      type: "editor",
      config: { path: "/w/src/a.ts", line: 3, col: 4 },
    });
    expect(claim(editorOpener, "/w/src/a.ts").config).toEqual({ path: "/w/src/a.ts" });
  });

  test("recognizes an editor that shows the same file, and no other", () => {
    const { isSame } = claim(editorOpener, "/w/src/a.ts");
    expect(isSame?.(pane("p1", "editor", { path: "/w/src/a.ts" }))).toBe(true);
    expect(isSame?.(pane("p2", "editor", { path: "/w/src/b.ts" }))).toBe(false);
  });

  test("refuses to replace an editor with unsaved edits", () => {
    const { canReplace } = claim(editorOpener, "/w/src/a.ts");
    saveDraft("p_dirty", { path: "/w/src/b.ts", content: "x", dirty: true });
    try {
      expect(canReplace?.(pane("p_dirty", "editor", { path: "/w/src/b.ts" }))).toBe(false);
      expect(canReplace?.(pane("p_clean", "editor", { path: "/w/src/b.ts" }))).toBe(true);
    } finally {
      dropDraft("p_dirty");
    }
  });
});

describe("markdown preview opener", () => {
  test("asks for a markdown pane and recognizes the preview of the same file", () => {
    const spec = claim(markdownOpener, "/w/README.md");
    expect(spec).toMatchObject({ type: "markdown", config: { path: "/w/README.md" } });
    expect(spec.isSame?.(pane("p1", "markdown", { path: "/w/README.md" }))).toBe(true);
    expect(spec.isSame?.(pane("p2", "markdown", { path: "/w/OTHER.md" }))).toBe(false);
  });

  test("never retargets a preview in place", () => {
    expect(claim(markdownOpener, "/w/README.md").canReplace?.(pane("p1", "markdown", {}))).toBe(
      false,
    );
  });
});

describe("editor.openLink", () => {
  const command = () => {
    const handler = editorClientManifest.commandHandlers?.["editor.openLink"];
    if (!handler) throw new Error('missing command "editor.openLink"');
    return handler;
  };

  test("opens the linked text from the asking pane, as a tab by default", () => {
    command()({
      text: "./b.ts:3",
      sourcePaneId: "p_src",
      sourcePath: "/w/src/a.ts",
      workspaceId: "w1",
    });
    expect(opened).toEqual([
      {
        target: { kind: "file", path: "./b.ts", line: 3 },
        from: { paneId: "p_src", path: "/w/src/a.ts", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
  });

  test("takes the placement the link pattern passes", () => {
    command()({ text: "src/a.ts", sourcePaneId: "p_src", placement: "tab" });
    expect(opened[0]?.placement).toBe("tab");
  });

  test("picks a file when there is no text", async () => {
    command()();
    await Promise.resolve();
    expect(picks).toEqual([{ paneType: "editor" }]);
  });
});

describe("pane.newEditor", () => {
  test("asks the shell for a file to show in a new editor pane", () => {
    editorClientManifest.commandHandlers?.["pane.newEditor"]?.();
    expect(picks).toEqual([{ paneType: "editor" }]);
  });

  test("narrows the choice to markdown files", () => {
    editorClientManifest.commandHandlers?.["pane.newMarkdown"]?.();
    expect(picks).toEqual([{ paneType: "markdown", extensions: [".md", ".markdown"] }]);
  });
});

describe("default views", () => {
  test("a plain open of a markdown file is claimed for the preview", () => {
    const target = file("/w/README.MD");
    expect(markdownDefaultOpener?.match?.(target, { target })).toBe(true);
    expect(claim(markdownDefaultOpener, "/w/README.MD")).toMatchObject({
      type: "markdown",
      config: { path: "/w/README.MD" },
    });
  });

  test("a plain open of any other file is left to the editor", () => {
    const target = file("/w/a.ts");
    expect(markdownDefaultOpener?.match?.(target, { target })).toBe(false);
    expect(editorOpener?.match).toBeUndefined();
  });

  test("the editor view opens a markdown file for editing", () => {
    expect(claim(editorViewOpener, "/w/README.md", { line: 3 })).toMatchObject({
      type: "editor",
      config: { path: "/w/README.md", line: 3 },
    });
  });
});

describe("editor.openFile", () => {
  const command = () =>
    editorClientManifest.commandHandlers?.["editor.openFile"] as (
      args?: Record<string, unknown>,
    ) => void;

  test("opens the path in the editor view beside the viewer", () => {
    command()({ path: "/w/README.md" });
    expect(opened).toEqual([
      {
        target: { kind: "file", path: "/w/README.md" },
        view: { id: "editor" },
        placement: "split",
      },
    ]);
  });

  test("picks a file when no path is given and no pane has one", async () => {
    command()();
    await Promise.resolve();
    expect(opened).toEqual([]);
    expect(picks).toEqual([{ paneType: "editor" }]);
  });
});
