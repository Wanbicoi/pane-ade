import { afterEach, describe, expect, test } from "bun:test";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render as renderBare, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { AcpPaneView } from "./AcpPaneView.tsx";
import { ActivityGroup } from "./ActivityGroup.tsx";
import type { ToolEntry } from "./activity.ts";

afterEach(cleanup);

// Agent text looks up the link patterns in the client's config.
const runtime = createTestRuntime([]);

function InClient({ children }: { children: ReactNode }) {
  return <ClientProvider runtime={runtime}>{children}</ClientProvider>;
}

/** The transcript reports its selection to the runtime, so it renders inside one. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: InClient });

const tool = (id: string, extra: Partial<ToolEntry> = {}): ToolEntry => ({
  kind: "tool",
  id,
  title: `call ${id}`,
  toolKind: "read",
  status: "completed",
  content: [],
  paths: [],
  ...extra,
});

const edit = (id: string, oldText: string | null, newText: string, path = "src/a.ts"): ToolEntry =>
  tool(id, {
    title: `Edit ${path}`,
    toolKind: "edit",
    content: [{ type: "diff", path, oldText, newText }],
    paths: [path],
  });

function group(
  tools: [ToolEntry, ...ToolEntry[]],
  options: { live?: boolean; open?: boolean } = {},
) {
  render(
    <ActivityGroup
      calls={tools}
      live={options.live ?? false}
      initiallyOpen={options.open ?? false}
      onOpenSubagent={() => {}}
    />,
  );
}

const summary = () => screen.getByRole("button", { name: /action/ });

/** Opens every call the reader has not opened yet: no call opens by itself. */
async function openCalls(): Promise<void> {
  for (const row of screen.getAllByRole("button", { name: /call|Generated|Edit|Search/ })) {
    if (row.getAttribute("aria-expanded") === "false") await userEvent.click(row);
  }
}

describe("an activity block, closed", () => {
  test("is one line with the count, and shows no call until it is opened", () => {
    group([tool("a"), tool("b"), tool("c")]);
    expect(summary().textContent).toContain("3 actions");
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list", { name: "Actions" })).toBeNull();
    expect(screen.queryByText("call a")).toBeNull();
  });

  test("says one action in the singular", () => {
    group([tool("a")]);
    expect(summary().textContent).toContain("1 action");
    expect(summary().textContent).not.toContain("1 actions");
  });

  test("names what failed and how many files the edits touched", () => {
    group([
      tool("a"),
      edit("b", "1", "2", "src/x.ts"),
      edit("c", "2", "3", "src/x.ts"),
      edit("d", null, "1", "src/y.ts"),
      tool("e", { status: "failed" }),
    ]);
    const text = summary().textContent ?? "";
    expect(text).toContain("5 actions");
    expect(text).toContain("1 failed");
    expect(text).toContain("2 files edited");
  });

  test("while the agent works it shows the latest action and the count", () => {
    group([tool("a"), tool("b", { title: "Read README.md", status: "in_progress" })], {
      live: true,
    });
    expect(summary().textContent).toContain("2 actions");
    expect(summary().textContent).not.toContain("Read README.md");
    const preview = document.querySelector("[data-pane-ade-slot=acp-activity-preview]");
    expect(preview?.textContent).toBe("Read README.md");
    expect(preview?.previousElementSibling).toBe(summary());
    expect(summary().closest("[data-live]")?.getAttribute("data-live")).toBe("true");
  });

  // A preview that went with its call would shorten the block under a reader at the end.
  test("while the agent works, the latest action stays in the preview after its call finishes", () => {
    group([tool("a", { title: "Read README.md", status: "completed" })], { live: true });
    const preview = document.querySelector("[data-pane-ade-slot=acp-activity-preview]");
    expect(preview?.textContent).toBe("Read README.md");
    expect(summary().closest("[data-live]")?.getAttribute("data-live")).toBe("false");
  });

  test("the preview goes once the block is opened or the turn is over", async () => {
    group([tool("a", { status: "in_progress" })], { live: true });
    await userEvent.click(summary());
    expect(document.querySelector("[data-pane-ade-slot=acp-activity-preview]")).toBeNull();
    cleanup();
    group([tool("a", { title: "Read README.md" })], { live: false });
    expect(document.querySelector("[data-pane-ade-slot=acp-activity-preview]")).toBeNull();
  });

  test("once the turn is over the same block is a summary, not a preview", () => {
    group([tool("a"), tool("b", { title: "Read README.md" })], { live: false });
    expect(summary().textContent).not.toContain("Read README.md");
    expect(summary().closest("[data-live]")?.getAttribute("data-live")).toBe("false");
  });
});

describe("an activity block, opened", () => {
  test("a click lists the calls and a second click closes the list", async () => {
    group([tool("a"), tool("b")]);
    await userEvent.click(summary());
    expect(summary().getAttribute("aria-expanded")).toBe("true");
    expect(
      within(screen.getByRole("list", { name: "Actions" })).getAllByRole("listitem"),
    ).toHaveLength(2);
    await userEvent.click(summary());
    expect(screen.queryByRole("list", { name: "Actions" })).toBeNull();
  });

  test("the open list's indent line closes it", async () => {
    group([tool("a"), tool("b")], { open: true });
    await userEvent.click(screen.getByRole("button", { name: "Fold this list" }));
    expect(screen.queryByRole("list", { name: "Actions" })).toBeNull();
    expect(summary().getAttribute("aria-expanded")).toBe("false");
  });

  test("a finished last call stays closed with the rest", () => {
    group(
      [
        tool("a", { content: [{ type: "text", text: "first output" }] }),
        tool("b", { content: [{ type: "text", text: "second output" }] }),
      ],
      { open: true },
    );
    expect(screen.queryByText("first output")).toBeNull();
    expect(screen.queryByText("second output")).toBeNull();
  });

  test("a completed tool result displays its raw image block below the preview title", () => {
    group([
      tool("image", {
        title: "Generated diagram",
        content: [{ type: "image", image: { mimeType: "image/png", data: "AAAA" } }],
      }),
    ]);
    const image = screen.getByRole("img", { name: "Generated diagram" });
    expect(image.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    const preview = document.querySelector("[data-pane-ade-slot=acp-activity-preview]");
    expect(preview?.contains(image)).toBe(false);
    expect(preview?.nextElementSibling).toBe(image);
  });

  test("an open tool call shows its raw image block in the result body", async () => {
    group(
      [
        tool("image", {
          title: "Generated diagram",
          status: "in_progress",
          content: [{ type: "image", image: { mimeType: "image/png", data: "AAAA" } }],
        }),
      ],
      { open: true, live: true },
    );
    await openCalls();
    const image = screen.getByRole("img", { name: "Generated diagram" });
    expect(image.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(image.closest('[data-pane-ade-slot="acp-tool-body"]')).not.toBeNull();
  });

  test("a call that runs, finishes or gives way to a newer one never opens or closes by itself", async () => {
    const running = tool("a", { status: RUN, content: [{ type: "text", text: "first output" }] });
    const view = render(
      <ActivityGroup calls={[running]} live initiallyOpen onOpenSubagent={() => {}} />,
    );
    expect(screen.queryByText("first output")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /call a/ }));
    const done = { ...running, status: "completed" as const };
    view.rerender(
      <ActivityGroup
        calls={[
          done,
          tool("b", { status: RUN, content: [{ type: "text", text: "second output" }] }),
        ]}
        onOpenSubagent={() => {}}
        live
        initiallyOpen
      />,
    );
    // The one the reader opened stays open and the newest call stays closed.
    expect(screen.getByText("first output")).toBeTruthy();
    expect(screen.queryByText("second output")).toBeNull();
  });

  test("every call is closed until the reader opens it, the running one too", () => {
    group(
      [
        tool("a", { content: [{ type: "text", text: "first output" }] }),
        tool("b", { status: "in_progress", content: [{ type: "text", text: "second output" }] }),
      ],
      { open: true },
    );
    expect(screen.queryByText("first output")).toBeNull();
    expect(screen.queryByText("second output")).toBeNull();
    const rows = screen.getAllByRole("button", { name: /call/ });
    expect(rows.map((row) => row.getAttribute("aria-expanded"))).toEqual(["false", "false"]);
  });

  test("any call opens and closes with a click, the last one included", async () => {
    group(
      [
        tool("a", { content: [{ type: "text", text: "first output" }] }),
        tool("b", { status: "in_progress", content: [{ type: "text", text: "second output" }] }),
      ],
      { open: true },
    );
    await userEvent.click(screen.getByRole("button", { name: /call a/ }));
    expect(screen.getByText("first output")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /call b/ }));
    expect(screen.getByText("second output")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /call b/ }));
    expect(screen.queryByText("second output")).toBeNull();
  });

  test("a row names its kind, its title and its state for a screen reader", () => {
    group(
      [tool("a", { status: "failed", title: "Search for it", toolKind: "search" }), tool("b")],
      { open: true },
    );
    expect(screen.getByRole("button", { name: "search: Search for it, failed" })).toBeTruthy();
  });

  test("an edit's row shows the lines it added and removed, counted from the two texts", () => {
    group([edit("a", "a\nb\nc", "a\nB\nc\nd"), tool("z")], { open: true });
    expect(screen.getByRole("button", { name: /Edit src\/a.ts/ }).textContent).toContain("+2 −1");
  });

  test("a call that edited nothing shows no count", () => {
    group([tool("a"), tool("b")], { open: true });
    expect(
      screen.getAllByRole("button", { name: /call/ }).some((row) => row.textContent?.includes("+")),
    ).toBe(false);
  });

  test("each kind of call gets its own icon, and an unknown kind a plain one", () => {
    const kinds = [
      "read",
      "edit",
      "delete",
      "move",
      "search",
      "execute",
      "think",
      "fetch",
      "weird",
    ];
    group(
      kinds.map((kind) => tool(`t:${kind}`, { title: `a ${kind} call`, toolKind: kind })) as [
        ToolEntry,
        ...ToolEntry[],
      ],
      { open: true },
    );
    const icons = kinds.map((kind) =>
      screen
        .getByRole("button", { name: new RegExp(`a ${kind} call`) })
        .querySelector("[data-icon]")
        ?.getAttribute("data-icon"),
    );
    expect(icons).toEqual([
      "file-text",
      "pencil",
      "trash-2",
      "move",
      "search",
      "square-terminal",
      "brain",
      "globe",
      "wrench",
    ]);
  });

  test("a running call shows it is running, and a failed one shows it failed", () => {
    group([tool("a", { status: "in_progress" }), tool("b", { status: "failed" })], { open: true });
    const [running, failed] = screen.getAllByRole("button", { name: /call/ });
    expect(running?.querySelector('[data-icon="loader-circle"]')).not.toBeNull();
    expect(failed?.querySelector('[data-icon="circle-alert"]')).not.toBeNull();
  });
});

const RUN = "in_progress" as const;

describe("what an open call shows", () => {
  test("its text is markdown, so a code fence shows as code", async () => {
    group([tool("a", { status: RUN, content: [{ type: "text", text: "```console\nhi\n```" }] })], {
      open: true,
    });
    await openCalls();
    expect(screen.getByText("hi", { selector: "code" })).toBeTruthy();
    expect(screen.queryByText(/```/)).toBeNull();
  });

  test("a diff shows the lines that changed with the ones around them, and folds the rest", async () => {
    const before = ["a", "b", "c", "d", "e", "f", "g", "h", "old", "i", "j"].join("\n");
    const after = before.replace("old", "new");
    group([{ ...edit("a", before, after), status: RUN }], { open: true });
    await openCalls();
    expect(screen.getByText("- old")).toBeTruthy();
    expect(screen.getByText("+ new")).toBeTruthy();
    // The lines around the change are shown (testing-library trims the two spaces that mark a
    // line as unchanged), and the long run before them is folded into one note.
    expect(screen.getByText("i")).toBeTruthy();
    expect(screen.getByText("h")).toBeTruthy();
    expect(screen.getByText("⋯ 6 unchanged lines")).toBeTruthy();
    expect(screen.queryByText("a")).toBeNull();
  });

  test("a file's closing newline does not show as an extra added line", async () => {
    group([{ ...edit("a", null, "hi\n", "a.txt"), status: RUN }], { open: true });
    await openCalls();
    expect(screen.getAllByText(/^\+ /).map((line) => line.textContent)).toEqual(["+ hi"]);
  });

  test("the paths it touched show only when its title does not name them", async () => {
    const search = (title: string) =>
      tool("a", { status: RUN, title, toolKind: "search", paths: ["src/a.ts", "src/b.ts"] });
    group([search("Search for the helper")], { open: true });
    await openCalls();
    expect(screen.getByText("src/a.ts · src/b.ts")).toBeTruthy();
    cleanup();
    group([search("Search src/a.ts and src/b.ts")], { open: true });
    await openCalls();
    expect(screen.queryByText("src/a.ts · src/b.ts")).toBeNull();
  });

  test("an open command call shows its whole command, one block per line", async () => {
    const command = `bun test --bail ${"--long-flag ".repeat(20)}\nbun run verify`;
    group([tool("a", { status: RUN, toolKind: "execute", title: command })], { open: true });
    expect(screen.queryByText(/^\$ bun test/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /bun test/ }));
    expect(screen.getByText(/^\$ bun test --bail .*--long-flag$/)).toBeTruthy();
    expect(screen.getByText("bun run verify")).toBeTruthy();
  });

  test("only a command call repeats its title in the open body", async () => {
    group([tool("a", { status: RUN, toolKind: "search", title: "Search for it" })], {
      open: true,
    });
    await openCalls();
    expect(screen.queryByText("$ Search for it")).toBeNull();
  });
});

describe("blocks in the conversation", () => {
  const view = (entries: AcpEntry[], state: "busy" | "ready") =>
    render(
      <AcpPaneView
        paneId="p_1"
        focused={false}
        state={{
          kind: "ready",
          status: { state, resumed: false, agent: "Claude Agent" },
          entries,
          commands: [],
          modes: null,
          configOptions: [],
          usage: null,
        }}
        onSend={() => undefined}
        onPickFile={async () => null}
        onCancel={() => undefined}
        onUnqueue={() => undefined}
        onSendNow={() => undefined}
        onAnswer={() => undefined}
        onReplyQuestion={() => undefined}
        onSetMode={() => undefined}
        onSetConfig={() => undefined}
        onRestart={() => undefined}
        subagents={[]}
        onOpenSubagent={() => undefined}
      />,
    );

  test("a prompt waiting between two runs is outside both, so it is never folded away", () => {
    view(
      [
        tool("a"),
        {
          kind: "permission",
          id: "p:1",
          title: "Write a.txt",
          options: [{ id: "yes", name: "Yes", kind: "allow_once" }],
        },
        tool("b"),
      ],
      "busy",
    );
    expect(screen.getAllByRole("button", { name: /action/ })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Yes" })).toBeTruthy();
  });

  test("a question and the reply around a run stay in the conversation", () => {
    view(
      [
        { kind: "message", id: "m1", role: "user", text: "do it" },
        tool("a"),
        tool("b"),
        { kind: "message", id: "m2", role: "agent", text: "Done." },
      ],
      "ready",
    );
    expect(screen.getAllByText("do it")[0]).toBeTruthy();
    expect(screen.getByText("Done.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /action/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /action/ }).textContent).toContain("2 actions");
  });

  test("only the last block is live, and only while the agent works", () => {
    const entries: AcpEntry[] = [
      tool("a", { title: "Read one" }),
      { kind: "message", id: "m1", role: "agent", text: "next" },
      tool("b", { title: "Read two", status: "in_progress" }),
    ];
    view(entries, "busy");
    const [earlier, latest] = screen.getAllByRole("button", { name: /action/ });
    expect(earlier?.textContent).toContain("1 action");
    expect(latest?.textContent).toContain("1 action");
    const previews = document.querySelectorAll("[data-pane-ade-slot=acp-activity-preview]");
    expect([...previews].map((preview) => preview.textContent)).toEqual(["Read two"]);
  });

  test("when the turn is over the last block is a summary like the rest", () => {
    view([tool("a", { title: "Read two", status: "completed" })], "ready");
    expect(screen.getByRole("button", { name: /action/ }).textContent).not.toContain("Read two");
  });

  test("a running subagent's row spins and carries no state text", () => {
    render(
      <ActivityGroup
        calls={[
          {
            kind: "subagent",
            entry: { kind: "subagent", id: "m:1", sessionId: "c1", direction: "sent", text: "go" },
            title: "Find callers",
            running: true,
          },
        ]}
        live
        initiallyOpen
        onOpenSubagent={() => {}}
      />,
    );
    expect(document.querySelector('[data-icon="loader-circle"]')).not.toBeNull();
    expect(document.querySelector("[data-pane-ade-slot=acp-activity-stat]")).toBeNull();
  });
});
