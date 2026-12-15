import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { seedClientState, usePaneView } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parseReviewView } from "../shared/contract/index.ts";
import type { FilePatch, GitChanges } from "../shared/index.ts";
import { ReviewPane } from "./ReviewPane.tsx";

afterEach(cleanup);
// A failed assertion must not leave a spied prototype method behind for the next test.
afterEach(() => mock.restore());

const ROOT = "/home/user/pane-ade";
const BINARY: FilePatch = { status: "binary", patch: "" };

/** The patch of a file whose one line changed. */
function changedLine(path: string): FilePatch {
  return {
    status: "ok",
    patch: [
      `diff --git a/${path} b/${path}`,
      `--- a/${path}`,
      `+++ b/${path}`,
      "@@ -1,3 +1,3 @@",
      " one",
      "-two",
      "+second",
      " three",
      "",
    ].join("\n"),
  };
}

/** A patch adding this many lines to a new file. */
function addedLines(path: string, count: number): FilePatch {
  const lines = Array.from({ length: count }, (_, index) => `+line ${index}`);
  return {
    status: "ok",
    patch: [
      `diff --git a/${path} b/${path}`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${path}`,
      `@@ -0,0 +1,${count} @@`,
      ...lines,
      "",
    ].join("\n"),
  };
}

interface Calls {
  list: unknown[];
  read: unknown[];
  /** The files whose old side the pane asked for, to show lines a patch leaves out. */
  base: unknown[];
  /** What the pane sent without waiting for an answer, such as a config change. */
  sent: Array<{ path: string; input: unknown }>;
  /** Show the same pane again with these config keys changed, as an open request does. */
  reconfigure: (config: Record<string, unknown>) => void;
}

function readPaths(calls: Calls): string[] {
  return calls.read.flatMap((input) =>
    typeof input === "object" && input !== null && "path" in input && typeof input.path === "string"
      ? [input.path]
      : [],
  );
}

/** Shows the file an explorer on the range would read from the review: its public view state. */
function ReviewedFile({ paneId }: { paneId: string }) {
  const top = parseReviewView(usePaneView(paneId)?.view).top;
  return <output aria-label="reviewed file">{top ?? ""}</output>;
}

interface MountOptions {
  config?: Record<string, unknown>;
  patchFor?: (path: string) => FilePatch;
  /** The old side of a file, as the server reads it when the pane asks for the hidden lines. */
  baseFor?: (path: string) => string | null;
}

function mount(changes: GitChanges | Error, id: string, options: MountOptions = {}): Calls {
  const calls: Calls = { list: [], read: [], base: [], sent: [], reconfigure: () => {} };
  const trpc = fakeTrpc({
    query(path, input) {
      if (path === "git.listChanges") {
        calls.list.push(input);
        if (changes instanceof Error) throw changes;
        return changes;
      }
      const file = typeof input === "object" && input !== null && "path" in input ? input.path : "";
      if (path === "git.readPatch") {
        calls.read.push(input);
        return options.patchFor?.(String(file)) ?? BINARY;
      }
      if (path === "git.readDiff") {
        calls.base.push(input);
        return { status: "ok", base: options.baseFor?.(String(file)) ?? null, current: null };
      }
      return undefined;
    },
  });
  calls.sent = trpc.sent;
  const runtime = createTestRuntime([], { trpc: trpc.client });
  const pane = {
    id,
    surfaceId: "w1",
    type: "review",
    config: { workspaceId: "w1", range: "main...HEAD", ...options.config },
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeWorkspaceId: "w1",
    panes: [pane],
  });
  const show = (shown: typeof pane) => (
    <ClientProvider runtime={runtime}>
      <ReviewPane pane={shown} />
      <ReviewedFile paneId={shown.id} />
    </ClientProvider>
  );
  const { rerender } = render(show(pane));
  calls.reconfigure = (config) =>
    rerender(show({ ...pane, config: { ...pane.config, ...config } }));
  return calls;
}

const FILES: GitChanges = {
  repo: true,
  truncated: false,
  changes: [
    { path: "src/a.ts", status: "modified" },
    { path: "src/gone.ts", status: "deleted" },
    { path: "src/b.ts", status: "added" },
  ],
};

const original = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");

/** Sections (by path) that start off screen; a test brings one near with `reveal`. */
const farAway = new Set<string>();
const reveal = new Map<string, () => void>();

/** NOTE: The test DOM never scrolls, so a section counts as on screen unless a test says it is far away. */
class Scroll {
  private readonly callback: (entries: { isIntersecting: boolean }[]) => void;
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.callback = callback;
  }
  observe(element: Element): void {
    const near = (): void => this.callback([{ isIntersecting: true }]);
    const path = element.getAttribute("aria-label") ?? "";
    if (farAway.has(path)) reveal.set(path, near);
    else near();
  }
  disconnect(): void {}
}

beforeEach(() => {
  farAway.clear();
  reveal.clear();
  Object.defineProperty(globalThis, "IntersectionObserver", { value: Scroll, configurable: true });
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "IntersectionObserver", original);
  else Reflect.deleteProperty(globalThis, "IntersectionObserver");
});

describe("a review pane", () => {
  test("gives every changed file its own section", async () => {
    mount(FILES, "review-1");

    expect(await screen.findByRole("region", { name: "src/a.ts" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "src/gone.ts" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "src/b.ts" })).toBeTruthy();
  });

  test("lists the files in the explorer's tree order, folders first", async () => {
    mount(
      {
        repo: true,
        truncated: false,
        changes: [
          { path: "a.ts", status: "modified" },
          { path: "src/b.ts", status: "modified" },
          { path: "src/nested/c.ts", status: "added" },
        ],
      },
      "review-order",
    );

    await screen.findByRole("region", { name: "a.ts" });

    const names = screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(names).toEqual(["src/nested/c.ts", "src/b.ts", "a.ts"]);
  });

  test("counts the files above the diffs", async () => {
    mount(FILES, "review-2");

    expect(await screen.findByText("3 files")).toBeTruthy();
  });

  test("asks for the files of the pane's range", async () => {
    const calls = mount(FILES, "review-3");

    await screen.findByRole("region", { name: "src/a.ts" });

    expect(calls.list).toEqual([{ workspaceId: "w1", range: "main...HEAD" }]);
  });

  test("loads each file's diff against the range", async () => {
    const calls = mount(FILES, "review-4");

    await screen.findAllByText("binary file — no text diff");

    expect(calls.read).toContainEqual({
      workspaceId: "w1",
      path: "src/a.ts",
      range: "main...HEAD",
    });
  });

  test("a range with no changes says so", async () => {
    mount({ repo: true, truncated: false, changes: [] }, "review-5");

    expect(await screen.findByText("no changes in this range")).toBeTruthy();
  });

  test("a bad range shows the server's reason", async () => {
    mount(new Error("unknown revision: nope"), "review-6");

    expect((await screen.findByRole("alert")).textContent).toBe("unknown revision: nope");
  });

  test("a workspace outside a repository is an error, not an empty review", async () => {
    mount({ repo: false, truncated: false, changes: [] }, "review-7");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "workspace is not a git repository",
    );
  });
});

describe("the sections of a review", () => {
  test("a section far from the screen loads its diff only once it comes near", async () => {
    farAway.add("src/b.ts");
    const calls = mount(FILES, "lazy");
    await screen.findAllByText("binary file — no text diff");
    expect(readPaths(calls)).toEqual(["src/a.ts"]);

    act(() => reveal.get("src/b.ts")?.());

    await waitFor(() => expect(readPaths(calls)).toEqual(["src/a.ts", "src/b.ts"]));
  });

  test("a deleted file starts folded and does not load", async () => {
    const calls = mount(FILES, "deleted");

    await screen.findAllByText("binary file — no text diff");

    expect(readPaths(calls)).not.toContain("src/gone.ts");
    expect(screen.getByRole("button", { name: "Fold src/gone.ts", expanded: false })).toBeTruthy();
  });

  test("unfolding a deleted file loads it", async () => {
    const calls = mount(FILES, "unfold");
    await screen.findAllByText("binary file — no text diff");

    await userEvent.click(screen.getByRole("button", { name: "Fold src/gone.ts" }));

    await waitFor(() => expect(readPaths(calls)).toContain("src/gone.ts"));
  });

  test("a section folds back to its header", async () => {
    mount(FILES, "fold");

    await userEvent.click(await screen.findByRole("button", { name: "Fold src/a.ts" }));

    expect(screen.getByRole("button", { name: "Fold src/a.ts", expanded: false })).toBeTruthy();
  });
});

describe("a very long diff", () => {
  const patchFor = (path: string): FilePatch =>
    path === "src/a.ts" ? addedLines(path, 900) : BINARY;

  test("waits behind a button, saying how long it is", async () => {
    mount(FILES, "long-1", { patchFor });

    expect(await screen.findByText(/large diff, about 900 changed lines/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show diff" })).toBeTruthy();
  });

  test("shows the diff once asked", async () => {
    mount(FILES, "long-2", { patchFor });

    await userEvent.click(await screen.findByRole("button", { name: "Show diff" }));

    expect(screen.queryByText(/large diff, about/)).toBeNull();
    expect(screen.getAllByRole("row")).toHaveLength(900);
  });

  test("is held back by the change list's line counts before its patch is fetched", async () => {
    const counted: GitChanges = {
      ...FILES,
      changes: [
        { path: "src/a.ts", status: "modified", stats: { added: 500, deleted: 400 } },
        { path: "src/b.ts", status: "added", stats: { added: 2, deleted: 0 } },
      ],
    };
    const calls = mount(counted, "long-3", { patchFor });

    expect(await screen.findByText(/large diff, about 900 changed lines/)).toBeTruthy();
    await screen.findAllByText("binary file — no text diff");

    expect(readPaths(calls)).toEqual(["src/b.ts"]);
  });

  test("is fetched once the button is pressed", async () => {
    const counted: GitChanges = {
      ...FILES,
      changes: [{ path: "src/a.ts", status: "modified", stats: { added: 900, deleted: 0 } }],
    };
    const calls = mount(counted, "long-4", { patchFor });

    await userEvent.click(await screen.findByRole("button", { name: "Show diff" }));

    await waitFor(() => expect(readPaths(calls)).toEqual(["src/a.ts"]));
  });
});

describe("a section's patch", () => {
  const two = (path: string): FilePatch => ({
    status: "ok",
    patch: [
      `diff --git a/${path} b/${path}`,
      `--- a/${path}`,
      `+++ b/${path}`,
      "@@ -1,2 +1,2 @@",
      " one",
      "-two",
      "+2",
      "@@ -60,2 +60,3 @@",
      " sixty",
      "+sixty and a bit",
      " sixty one",
      "",
    ].join("\n"),
  });
  const oldSide = Array.from({ length: 70 }, (_, index) =>
    index === 0 ? "one" : index === 1 ? "two" : index === 59 ? "sixty" : `line ${index + 1}`,
  ).join("\n");

  test("draws a removed and an added line, each on a row of its own", async () => {
    mount(FILES, "patch-1", { patchFor: changedLine });

    expect(await screen.findAllByRole("cell", { name: "two" })).toHaveLength(2);
    expect(screen.getAllByRole("cell", { name: "second" })).toHaveLength(2);
    expect(screen.getAllByRole("row")).toHaveLength(8);
  });

  test("says when a file has no change to show", async () => {
    mount(FILES, "patch-2", { patchFor: () => ({ status: "ok", patch: "" }) });

    expect((await screen.findAllByText("no changes to show")).length).toBeGreaterThan(0);
  });

  test("reads without whitespace changes when the pane's config asks", async () => {
    const calls = mount(FILES, "patch-3", { config: { ignoreWhitespace: true } });

    await screen.findAllByText("binary file — no text diff");

    expect(calls.read).toContainEqual({
      workspaceId: "w1",
      path: "src/a.ts",
      range: "main...HEAD",
      ignoreWhitespace: true,
    });
  });

  test("hides the lines between two hunks behind a button", async () => {
    mount(FILES, "patch-4", { patchFor: two, baseFor: () => oldSide });

    const buttons = await screen.findAllByRole("button", { name: "Show 57 hidden lines" });

    expect(buttons.length).toBeGreaterThan(0);
  });

  test("shows a step of the hidden lines next to the hunk below, reading the file once", async () => {
    const calls = mount(FILES, "patch-5", { patchFor: two, baseFor: () => oldSide });

    const [button] = await screen.findAllByRole("button", { name: "Show 57 hidden lines" });
    if (!button) throw new Error("no button for the hidden lines");
    await userEvent.click(button);

    await waitFor(() =>
      expect(screen.queryAllByRole("button", { name: /hidden lines/ })).toHaveLength(1),
    );
    expect(calls.base.length).toBe(1);
    expect(screen.getAllByRole("cell", { name: "line 59" })).toHaveLength(1);
  });

  test("keeps a line's code in one cell once it is coloured", async () => {
    mount(FILES, "patch-6", {
      patchFor: (path) => ({
        status: "ok",
        patch: [
          `diff --git a/${path} b/${path}`,
          `--- a/${path}`,
          `+++ b/${path}`,
          "@@ -1,1 +1,1 @@",
          "-const answer = 41;",
          "+const answer = 42;",
          "",
        ].join("\n"),
      }),
    });

    expect(await screen.findAllByRole("cell", { name: "const answer = 42;" })).toHaveLength(2);
  });
});

describe("the file the reader scrolled to", () => {
  const TOPS = { "src/a.ts": -300, "src/b.ts": -20, "src/gone.ts": 400 };

  /** The column's top edge is 0; each section starts where `tops` says (px, negative is above). */
  function layOut(tops: Record<string, number>): void {
    spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, tops[this.getAttribute("aria-label") ?? ""] ?? 0, 0, 0);
    });
  }

  /** The animation frames the column asked for; a test runs them when it says so. */
  const frames: FrameRequestCallback[] = [];

  function runFrames(): void {
    act(() => {
      for (const frame of frames.splice(0)) frame(0);
    });
  }

  function reviewedFile(): string | null {
    return screen.getByLabelText("reviewed file").textContent;
  }

  async function mountColumn(id: string, config?: Record<string, unknown>): Promise<HTMLElement> {
    layOut(TOPS);
    spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
    mount(FILES, id, config ? { config } : {});
    const section = await screen.findByRole("region", { name: "src/a.ts" });
    const column = section.parentElement;
    if (!column) throw new Error("a section has no column");
    return column;
  }

  test("is recorded as the review's view, so an explorer can follow it", async () => {
    const column = await mountColumn("top-1");

    fireEvent.scroll(column);
    runFrames();

    expect(reviewedFile()).toBe("src/b.ts");
  });

  test("is not recorded while the jump an explorer click asked for settles", async () => {
    const column = await mountColumn("top-2", { focus: "src/b.ts", focusAt: 1 });

    fireEvent.scroll(column);
    runFrames();

    expect(reviewedFile()).toBe("");
  });

  test("is recorded again once the reader scrolls after such a jump", async () => {
    const column = await mountColumn("top-3", { focus: "src/b.ts", focusAt: 1 });

    fireEvent.wheel(column);
    fireEvent.scroll(column);
    runFrames();

    expect(reviewedFile()).toBe("src/b.ts");
  });
});

describe("the file an explorer opened", () => {
  test("scrolls to that file's section", async () => {
    const scroll = spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    mount(FILES, "focus", { config: { focus: "src/b.ts" } });

    await screen.findByRole("region", { name: "src/b.ts" });

    await waitFor(() => expect(scroll).toHaveBeenCalled());
    scroll.mockRestore();
  });

  test("scrolls again when the same file is asked for again", async () => {
    const scroll = spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const calls = mount(FILES, "focus-again", { config: { focus: "src/b.ts", focusAt: 1 } });
    await screen.findByRole("region", { name: "src/b.ts" });
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    scroll.mockClear();

    act(() => calls.reconfigure({ focusAt: 2 }));

    await waitFor(() => expect(scroll).toHaveBeenCalled());
  });

  test("does not scroll when nothing was asked for again", async () => {
    const scroll = spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const calls = mount(FILES, "focus-quiet", { config: { focus: "src/b.ts", focusAt: 1 } });
    await screen.findByRole("region", { name: "src/b.ts" });
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    scroll.mockClear();

    act(() => calls.reconfigure({ range: "main...HEAD" }));

    expect(scroll).not.toHaveBeenCalled();
  });

  test("marks that file's section as selected", async () => {
    mount(FILES, "focus-mark", { config: { focus: "src/b.ts" } });

    const region = await screen.findByRole("region", { name: "src/b.ts" });

    expect(region.getAttribute("aria-current")).toBe("true");
  });

  test("a split review puts a removed line and its replacement on one row", async () => {
    mount(FILES, "review-split", {
      config: { layout: "split" },
      patchFor: changedLine,
    });

    expect(await screen.findAllByRole("cell", { name: "second" })).toHaveLength(2);
    expect(screen.getAllByRole("row")).toHaveLength(6);
  });
});
