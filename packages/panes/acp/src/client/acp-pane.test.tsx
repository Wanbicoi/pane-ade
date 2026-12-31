import { afterEach, describe, expect, test } from "bun:test";
import { seedStore } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpImage,
  AcpModes,
  AcpQuestionReply,
  AcpStatus,
  AcpUsage,
} from "../shared/index.ts";
import { AcpPaneView } from "./AcpPaneView.tsx";
import type { Mention } from "./mention.ts";
import { useAcpState } from "./state.ts";
import type { AcpViewState } from "./view-state.ts";

afterEach(() => {
  cleanup();
  seedStore(useAcpState, { drafts: {} });
});

// Agent text looks up the link patterns in the client's config.
const runtime = createTestRuntime([]);

function InClient({ children }: { children: ReactNode }) {
  return <ClientProvider runtime={runtime}>{children}</ClientProvider>;
}

interface Calls {
  sent: string[];
  attached: string[][];
  images: AcpImage[][];
  picks: number;
  cancelled: number;
  unqueued: string[];
  sentNow: string[];
  answers: [string, string | null][];
  replies: [string, AcpQuestionReply][];
  modes: string[];
  config: [string, string | boolean][];
  restarted: number;
}

function setup(state: AcpViewState, pick: Mention | null = null, focused = false) {
  const calls: Calls = {
    sent: [],
    attached: [],
    images: [],
    picks: 0,
    cancelled: 0,
    unqueued: [],
    sentNow: [],
    answers: [],
    replies: [],
    modes: [],
    config: [],
    restarted: 0,
  };
  // The shell wraps every pane in a host it focuses.
  render(
    <div data-pane-host="p_1" tabIndex={-1}>
      <AcpPaneView
        paneId="p_1"
        state={state}
        focused={focused}
        onSend={(text, mentions, images) => {
          calls.sent.push(text);
          calls.attached.push(mentions);
          calls.images.push(images);
        }}
        onPickFile={async () => {
          calls.picks += 1;
          // The shell's search takes the keyboard while it is open.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          return pick;
        }}
        onCancel={() => {
          calls.cancelled += 1;
        }}
        onUnqueue={(queuedId) => calls.unqueued.push(queuedId)}
        onSendNow={(queuedId) => calls.sentNow.push(queuedId)}
        onAnswer={(entryId, optionId) => calls.answers.push([entryId, optionId])}
        onReplyQuestion={(entryId, reply) => calls.replies.push([entryId, reply])}
        onSetMode={(modeId) => calls.modes.push(modeId)}
        onSetConfig={(configId, value) => calls.config.push([configId, value])}
        onRestart={() => {
          calls.restarted += 1;
        }}
        subagents={[]}
        onOpenSubagent={() => undefined}
      />
    </div>,
    // The transcript reports its selection to the runtime, so it renders inside one.
    { wrapper: InClient },
  );
  return calls;
}

const ready = (
  entries: AcpEntry[],
  status: Partial<AcpStatus> = {},
  commands: AcpCommand[] = [],
  modes: AcpModes | null = null,
  usage: AcpUsage | null = null,
  configOptions: AcpConfigOption[] = [],
): AcpViewState => ({
  kind: "ready",
  status: { state: "ready", resumed: false, agent: "Claude Agent", ...status },
  entries,
  commands,
  modes,
  configOptions,
  usage,
});

const twoModes: AcpModes = {
  current: "default",
  available: [
    { id: "default", name: "Default", description: "Ask before editing" },
    { id: "plan", name: "Plan" },
  ],
};

const modelOption: AcpConfigOption = {
  id: "model",
  name: "Model",
  description: "AI model to use",
  category: "model",
  type: "select",
  current: "opus",
  values: [
    { value: "opus", name: "Opus" },
    { value: "sonnet", name: "Sonnet", description: "Fast" },
  ],
};

const effortOption: AcpConfigOption = {
  id: "effort",
  name: "Effort",
  category: "thought_level",
  type: "select",
  current: "high",
  values: [
    { value: "low", name: "Low" },
    { value: "high", name: "High" },
  ],
};

const modeOption: AcpConfigOption = {
  id: "mode",
  name: "Mode",
  category: "mode",
  type: "select",
  current: "default",
  values: [
    { value: "default", name: "Default" },
    { value: "plan", name: "Plan" },
  ],
};

const commands: AcpCommand[] = [
  { name: "compact", kind: "command", description: "Compact the conversation" },
  { name: "context", kind: "command", description: "Show context usage" },
  { name: "model", kind: "command", description: "Switch model", hint: "<name>" },
];

const permission = (outcome?: string): AcpEntry => ({
  kind: "permission",
  id: "p:1",
  title: "Run rm",
  options: [
    { id: "yes", name: "Allow once", kind: "allow_once" },
    { id: "no", name: "Reject", kind: "reject_once" },
  ],
  ...(outcome === undefined ? {} : { outcome }),
});

describe("agent chat pane", () => {
  test("says it is starting while there is no session yet", () => {
    setup({ kind: "loading" });
    expect(screen.getByText("Starting the agent…")).toBeTruthy();
  });

  test("shows why the start failed and offers to try again", async () => {
    const calls = setup({ kind: "error", message: "could not start claude" });
    expect(screen.getByRole("alert").textContent).toBe("could not start claude");
    await userEvent.click(screen.getByRole("button", { name: /try again/ }));
    expect(calls.restarted).toBe(1);
  });

  test("the option row shows how much of the context window is used, and the share on hover", () => {
    setup(ready([], {}, [], null, { used: 42_000, size: 200_000 }));
    const line = screen.getByText("42k / 200k");
    expect(line.getAttribute("title")).toBe("42,000 of 200,000 tokens in the context window (21%)");
  });

  test("an agent that reports no usage shows none", () => {
    setup(ready([]));
    expect(screen.queryByText(/tokens|\/ /)).toBeNull();
  });

  test("a message typed and not sent is still there when the pane is shown again", async () => {
    setup(ready([]));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Message the agent" }),
      "half a thought",
    );
    cleanup();
    setup(ready([]));
    expect(
      (screen.getByRole("textbox", { name: "Message the agent" }) as HTMLTextAreaElement).value,
    ).toBe("half a thought");
  });

  test("invites a first message when the conversation is empty", () => {
    setup(ready([]));
    expect(screen.getByText("Ask the agent something.")).toBeTruthy();
  });

  test("a key pressed on a control in the pane is typed into the message box", async () => {
    setup(ready([permission()]));
    const box = screen.getByRole("textbox", { name: "Message the agent" }) as HTMLTextAreaElement;
    screen.getByRole("button", { name: "Allow once" }).focus();
    await userEvent.keyboard("hi");
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("hi");
  });

  test("a key pressed with the pane's host focused is typed into the message box", async () => {
    setup(ready([]));
    const box = screen.getByRole("textbox", { name: "Message the agent" }) as HTMLTextAreaElement;
    const host = document.querySelector("[data-pane-host]") as HTMLElement;
    host.focus();
    await userEvent.keyboard("yo");
    expect(box.value).toBe("yo");
  });

  test("a pane that becomes focused takes the keyboard from wherever it was", async () => {
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();
    setup(ready([]), null, true);
    const box = screen.getByRole("textbox", { name: "Message the agent" }) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(box);
    await userEvent.keyboard("hello");
    expect(box.value).toBe("hello");
    elsewhere.remove();
  });

  test("the message box turns the browser's own suggestions off", () => {
    setup(ready([]));
    const box = screen.getByRole("textbox", { name: "Message the agent" });
    expect(box.getAttribute("autocomplete")).toBe("off");
  });

  test("a message typed from above the end brings the chat to its end", async () => {
    const lines: AcpEntry[] = Array.from({ length: 6 }, (_, index) => ({
      kind: "message",
      id: `m${index}`,
      role: index % 2 === 0 ? "user" : "agent",
      text: `line ${index}`,
    }));
    setup(ready(lines));
    const log = screen.getByRole("log");
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
    // The reader scrolls down to the end, then up to read an earlier reply.
    fireEvent.wheel(log, { deltaY: 120 });
    log.scrollTop = 800;
    fireEvent.scroll(log);
    fireEvent.wheel(log, { deltaY: -120 });
    log.scrollTop = 300;
    fireEvent.scroll(log);

    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this);
    };
    try {
      await userEvent.type(
        screen.getByRole("textbox", { name: "Message the agent" }),
        "next question{Enter}",
      );
    } finally {
      Element.prototype.scrollIntoView = original;
    }

    expect(scrolled.map((element) => element.getAttribute("data-pane-ade-slot"))).toContain(
      "acp-transcript-end",
    );
  });

  test("sends what is typed on Enter and clears the box", async () => {
    const calls = setup(ready([]));
    const box = screen.getByRole("textbox", { name: "Message the agent" });
    await userEvent.type(box, "fix the bug{Enter}");
    expect(calls.sent).toEqual(["fix the bug"]);
    expect((box as HTMLTextAreaElement).value).toBe("");
  });

  test("Shift+Enter writes a new line instead of sending", async () => {
    const calls = setup(ready([]));
    const box = screen.getByRole("textbox", { name: "Message the agent" }) as HTMLTextAreaElement;
    await userEvent.type(box, "one{Shift>}{Enter}{/Shift}two");
    expect(calls.sent).toEqual([]);
    expect(box.value).toBe("one\ntwo");
    await userEvent.keyboard("{Enter}");
    expect(calls.sent).toEqual(["one\ntwo"]);
  });

  test("a rail of dots, one per message the user wrote, scrolls back to that message", async () => {
    setup(
      ready([
        { kind: "message", id: "m1", role: "user", text: "first question" },
        { kind: "message", id: "m2", role: "agent", text: "an answer" },
        { kind: "message", id: "m3", role: "user", text: "second question" },
      ]),
    );
    const rail = screen.getByRole("navigation", { name: "Your messages" });
    const dots = within(rail).getAllByRole("button");
    expect(dots.map((dot) => dot.getAttribute("aria-label"))).toEqual([
      "Jump to: first question",
      "Jump to: second question",
    ]);
    const target = document.querySelector('[data-entry-id="m1"]') as HTMLElement;
    const jumped: HTMLElement[] = [];
    target.scrollIntoView = () => {
      jumped.push(target);
    };
    await userEvent.click(dots[0] as HTMLElement);
    expect(jumped).toEqual([target]);
  });

  test("a button scrolls back to the bottom once the reader has scrolled up", async () => {
    setup(ready([{ kind: "message", id: "m1", role: "agent", text: "an answer" }]));
    expect(screen.queryByRole("button", { name: "Scroll to bottom" })).toBeNull();
    const log = screen.getByRole("log");
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
    log.scrollTop = 0;
    fireEvent.scroll(log);
    const button = await screen.findByRole("button", { name: "Scroll to bottom" });
    const scrolled: unknown[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    await userEvent.click(button);
    expect(scrolled).toHaveLength(1);
    log.scrollTop = 800;
    fireEvent.scroll(log);
    expect(screen.queryByRole("button", { name: "Scroll to bottom" })).toBeNull();
  });

  test("a reply that grows after it arrives, as an image loads, keeps the view at the end", () => {
    const observers: { callback: () => void; watched: Element[] }[] = [];
    const realObserver = globalThis.ResizeObserver;
    const realScroll = Element.prototype.scrollIntoView;
    class FakeResizeObserver {
      private readonly watched: Element[] = [];
      constructor(callback: () => void) {
        observers.push({ callback, watched: this.watched });
      }
      observe(element: Element): void {
        this.watched.push(element);
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    try {
      setup(ready([{ kind: "message", id: "m1", role: "agent", text: "here is the image" }]));
      const log = screen.getByRole("log");
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
      Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
      log.scrollTop = 800;
      fireEvent.scroll(log);
      scrolled.length = 0;
      // The image lands: its block grows, and no entry changes.
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1400 });
      for (const observer of observers) observer.callback();
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0]?.getAttribute("data-pane-ade-slot")).toBe("acp-transcript-end");
    } finally {
      globalThis.ResizeObserver = realObserver;
      Element.prototype.scrollIntoView = realScroll;
    }
  });

  test("a layout change that pulls the view up, with no reader input, keeps the view following the end", () => {
    const observers: { callback: () => void }[] = [];
    const realObserver = globalThis.ResizeObserver;
    const realScroll = Element.prototype.scrollIntoView;
    class FakeResizeObserver implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback: () => callback([], this) });
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = FakeResizeObserver;
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    try {
      setup(ready([{ kind: "message", id: "m1", role: "agent", text: "a long reply" }]));
      const log = screen.getByRole("log");
      Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
      log.scrollTop = 800;
      fireEvent.scroll(log);
      // The viewport grows during layout: the browser pulls the offset up, and nobody scrolled.
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1240 });
      log.scrollTop = 700;
      fireEvent.scroll(log);
      scrolled.length = 0;
      for (const observer of observers) observer.callback();
      expect(scrolled).toHaveLength(1);
    } finally {
      globalThis.ResizeObserver = realObserver;
      Element.prototype.scrollIntoView = realScroll;
    }
  });

  test("a wheel up leaves the end, so a reply that then grows does not pull the view back", () => {
    const observers: { callback: () => void }[] = [];
    const realObserver = globalThis.ResizeObserver;
    const realScroll = Element.prototype.scrollIntoView;
    class FakeResizeObserver implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback: () => callback([], this) });
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = FakeResizeObserver;
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    try {
      setup(ready([{ kind: "message", id: "m1", role: "agent", text: "a long reply" }]));
      const log = screen.getByRole("log");
      Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
      log.scrollTop = 800;
      fireEvent.scroll(log);
      fireEvent.wheel(log, { deltaY: -120 });
      log.scrollTop = 600;
      fireEvent.scroll(log);
      expect(screen.queryByRole("button", { name: "Scroll to bottom" })).not.toBeNull();
      Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1240 });
      scrolled.length = 0;
      for (const observer of observers) observer.callback();
      expect(scrolled).toHaveLength(0);
    } finally {
      globalThis.ResizeObserver = realObserver;
      Element.prototype.scrollIntoView = realScroll;
    }
  });

  test("a conversation with a single message of the user's already has a rail of one dot", () => {
    setup(ready([{ kind: "message", id: "m1", role: "user", text: "only one" }]));
    const rail = screen.getByRole("navigation", { name: "Your messages" });
    expect(within(rail).getAllByRole("button")).toHaveLength(1);
  });

  test("a conversation without a message of the user's has no rail", () => {
    setup(ready([]));
    expect(screen.queryByRole("navigation", { name: "Your messages" })).toBeNull();
  });

  test("does not send an empty message", async () => {
    const calls = setup(ready([]));
    await userEvent.type(screen.getByRole("textbox"), "   {Enter}");
    expect(calls.sent).toEqual([]);
    expect((screen.getByRole("button", { name: /send/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("while the agent works a stop button joins the button that queues", async () => {
    const calls = setup(ready([], { state: "busy" }));
    await userEvent.click(screen.getByRole("button", { name: /stop/ }));
    expect(calls.cancelled).toBe(1);
    expect(screen.getByRole("button", { name: /queue/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /send/ })).toBeNull();
  });

  test("a message written while the agent works is handed over on Enter, to be queued", async () => {
    const calls = setup(ready([], { state: "busy" }));
    await userEvent.type(screen.getByRole("textbox"), "and also this{Enter}");
    expect(calls.sent).toEqual(["and also this"]);
  });

  describe("the queue", () => {
    const waiting = {
      state: "busy" as const,
      queued: [
        { id: "q1", text: "first" },
        { id: "q2", text: "second" },
      ],
    };

    test("lists each queued message above the box", () => {
      setup(ready([], waiting));
      const list = screen.getByRole("list", { name: "Queued messages" });
      expect(
        within(list)
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["first", "second"]);
    });

    test("shows nothing when nothing waits", () => {
      setup(ready([], { state: "busy" }));
      expect(screen.queryByRole("list", { name: "Queued messages" })).toBeNull();
    });

    test("a message is taken back, or sent now, by its own buttons", async () => {
      const calls = setup(ready([], waiting));
      await userEvent.click(screen.getByRole("button", { name: "Remove from the queue: first" }));
      await userEvent.click(screen.getByRole("button", { name: "Send now: second" }));
      expect(calls.unqueued).toEqual(["q1"]);
      expect(calls.sentNow).toEqual(["q2"]);
    });
  });

  describe("the permission mode", () => {
    test("the status line names the current mode, and choosing another switches to it", async () => {
      const calls = setup(ready([], {}, [], twoModes));
      const picker = screen.getByRole("button", { name: "Permission mode: Default" });
      await userEvent.click(picker);
      await userEvent.click(await screen.findByRole("menuitem", { name: /Plan/ }));
      expect(calls.modes).toEqual(["plan"]);
    });

    test("the menu lists every mode the agent offers and marks the current one", async () => {
      setup(ready([], {}, [], twoModes));
      await userEvent.click(screen.getByRole("button", { name: "Permission mode: Default" }));
      const items = await screen.findAllByRole("menuitem");
      expect(items.map((item) => item.textContent?.trim())).toEqual(["Default", "Plan"]);
      expect(items[0]?.getAttribute("aria-current")).toBe("true");
      expect(items[1]?.getAttribute("aria-current")).toBe("false");
    });

    test("an agent with no modes, or only one, shows no picker", () => {
      setup(ready([]));
      expect(screen.queryByRole("button", { name: /Permission mode/ })).toBeNull();
      cleanup();
      setup(ready([], {}, [], { current: "only", available: [{ id: "only", name: "Only" }] }));
      expect(screen.queryByRole("button", { name: /Permission mode/ })).toBeNull();
    });

    test("a stopped session cannot switch", () => {
      setup(ready([], { state: "error", error: "died" }, [], twoModes));
      const picker = screen.getByRole("button", { name: "Permission mode: Default" });
      expect((picker as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe("the session options", () => {
    test("each option gets a picker carrying its current value", () => {
      setup(ready([], {}, [], null, null, [modelOption, effortOption]));
      expect(screen.getByRole("button", { name: "Model: Opus" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Effort: High" })).toBeTruthy();
    });

    test("choosing a value sets that option", async () => {
      const calls = setup(ready([], {}, [], null, null, [modelOption, effortOption]));
      await userEvent.click(screen.getByRole("button", { name: "Model: Opus" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: /Sonnet/ }));
      expect(calls.config).toEqual([["model", "sonnet"]]);
    });

    test("the menu lists the values in the agent's order and marks the current one", async () => {
      setup(ready([], {}, [], null, null, [modelOption]));
      await userEvent.click(screen.getByRole("button", { name: "Model: Opus" }));
      const items = await screen.findAllByRole("menuitem");
      expect(items.map((item) => item.textContent?.trim())).toEqual(["Opus", "Sonnet"]);
      expect(items[0]?.getAttribute("aria-current")).toBe("true");
      expect(items[1]?.getAttribute("aria-current")).toBe("false");
      expect(items[1]?.getAttribute("title")).toBe("Fast");
    });

    test("a boolean option switches between on and off", async () => {
      const fast: AcpConfigOption = {
        id: "fast",
        name: "Fast mode",
        type: "boolean",
        current: false,
      };
      const calls = setup(ready([], {}, [], null, null, [fast]));
      await userEvent.click(screen.getByRole("button", { name: "Fast mode: Off" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: /On/ }));
      expect(calls.config).toEqual([["fast", true]]);
    });

    test("the agent's mode option replaces the older mode picker", async () => {
      const calls = setup(ready([], {}, [], twoModes, null, [modeOption]));
      expect(screen.queryByRole("button", { name: /Permission mode/ })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Mode: Default" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: /Plan/ }));
      expect(calls.config).toEqual([["mode", "plan"]]);
    });

    test("an option with one value shows no picker", () => {
      setup(
        ready([], {}, [], null, null, [
          { ...modelOption, values: [{ value: "opus", name: "Opus" }] },
        ]),
      );
      expect(screen.queryByRole("button", { name: /Model/ })).toBeNull();
    });

    test("an agent with no options shows no picker", () => {
      setup(ready([]));
      expect(screen.queryByRole("button", { name: /Model/ })).toBeNull();
    });

    test("a stopped session cannot change an option", () => {
      setup(ready([], { state: "error", error: "died" }, [], null, null, [modelOption]));
      const picker = screen.getByRole("button", { name: "Model: Opus" });
      expect((picker as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe("the agent's questions", () => {
    const field = (
      key: string,
      label: string,
      kind: "choice" | "multi" | "text" | "boolean",
      extra: {
        required?: boolean;
        numeric?: boolean;
        options?: string[];
        described?: Record<string, string>;
      } = {},
    ) => ({
      key,
      label,
      kind,
      numeric: extra.numeric ?? false,
      required: extra.required ?? false,
      options: (extra.options ?? []).map((value) => {
        const description = extra.described?.[value];
        return { value, label: value, ...(description ? { description } : {}) };
      }),
    });
    const question = (
      fields: ReturnType<typeof field>[],
      more: {
        outcome?: "answered" | "declined" | "cancelled";
        answers?: Record<string, string | string[] | boolean>;
      } = {},
    ): AcpEntry => ({ kind: "question", id: "q:1", message: "Which library?", fields, ...more });

    test("a choice is picked with a toggle, sent with the button, and taken back by pressing it again", async () => {
      const calls = setup(
        ready([question([field("q0", "Library", "choice", { options: ["zod", "valibot"] })])]),
      );
      const zod = screen.getByRole("button", { name: "zod" });
      expect(zod.getAttribute("aria-pressed")).toBe("false");
      await userEvent.click(zod);
      expect(zod.getAttribute("aria-pressed")).toBe("true");
      await userEvent.click(screen.getByRole("button", { name: "valibot" }));
      expect(zod.getAttribute("aria-pressed")).toBe("false");
      await userEvent.click(screen.getByRole("button", { name: "send answer" }));
      expect(calls.replies).toEqual([["q:1", { action: "accept", answers: { q0: "valibot" } }]]);
    });

    test("what the agent says about an option is shown beside it, not hidden in a tooltip", async () => {
      const calls = setup(
        ready([
          question([
            field("q0", "Library", "choice", {
              options: ["zod", "valibot", "ajv"],
              described: { zod: "schemas that infer types", valibot: "a smaller bundle" },
            }),
          ]),
        ]),
      );
      expect(screen.getByText("schemas that infer types")).toBeTruthy();
      expect(screen.getByText("a smaller bundle")).toBeTruthy();
      const ajv = screen.getByRole("button", { name: "ajv" });
      expect(ajv.textContent).toBe("ajv");
      expect(ajv.getAttribute("data-described")).toBe("false");
      const zodBlock = screen.getByRole("button", { name: /zod/ });
      expect(zodBlock.getAttribute("data-described")).toBe("true");
      expect(zodBlock.textContent).toBe("zodschemas that infer types");
      await userEvent.click(zodBlock);
      expect(zodBlock.getAttribute("aria-pressed")).toBe("true");
      await userEvent.click(screen.getByRole("button", { name: "send answer" }));
      expect(calls.replies[0]?.[1]).toEqual({ action: "accept", answers: { q0: "zod" } });
    });

    test("a multi choice takes several picks and drops one when pressed again", async () => {
      const calls = setup(
        ready([question([field("q0", "Features", "multi", { options: ["a", "b", "c"] })])]),
      );
      await userEvent.click(screen.getByRole("button", { name: "a" }));
      await userEvent.click(screen.getByRole("button", { name: "c" }));
      await userEvent.click(screen.getByRole("button", { name: "a" }));
      await userEvent.click(screen.getByRole("button", { name: "send answer" }));
      expect(calls.replies[0]?.[1]).toEqual({ action: "accept", answers: { q0: ["c"] } });
    });

    test("text and yes-or-no fields answer alongside the choice, an empty one is left out", async () => {
      const calls = setup(
        ready([
          question([
            field("q0", "Library", "choice", { options: ["zod"] }),
            field("note", "Other", "text"),
            field("blank", "Spare", "text"),
            field("sure", "Sure?", "boolean"),
          ]),
        ]),
      );
      await userEvent.click(screen.getByRole("button", { name: "zod" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Other" }), "with a note");
      await userEvent.click(screen.getByRole("checkbox", { name: "Sure?" }));
      await userEvent.click(screen.getByRole("button", { name: "send answer" }));
      expect(calls.replies[0]?.[1]).toEqual({
        action: "accept",
        answers: { q0: "zod", note: "with a note", sure: true },
      });
    });

    test("a required field keeps the send button off until it has an answer", async () => {
      setup(
        ready([question([field("q0", "Library", "choice", { required: true, options: ["zod"] })])]),
      );
      const send = screen.getByRole("button", { name: "send answer" }) as HTMLButtonElement;
      expect(send.disabled).toBe(true);
      expect(screen.getByText("Library (required)")).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "zod" }));
      expect(send.disabled).toBe(false);
    });

    test("the decline button sits left of the send button, like a form's cancel and submit", () => {
      setup(ready([question([field("note", "Note", "text")])]));
      const send = screen.getByRole("button", { name: "send answer" });
      const decline = screen.getByRole("button", { name: "decline" });
      expect(decline.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    test("declining sends a refusal, and Enter in a text field sends the answers", async () => {
      const calls = setup(ready([question([field("note", "Note", "text")])]));
      await userEvent.type(screen.getByRole("textbox", { name: "Note" }), "ok{Enter}");
      expect(calls.replies[0]?.[1]).toEqual({ action: "accept", answers: { note: "ok" } });
      await userEvent.click(screen.getByRole("button", { name: "decline" }));
      expect(calls.replies[1]).toEqual(["q:1", { action: "decline" }]);
    });

    test("a message can be sent while a question waits, and the box offers send, not stop", async () => {
      const calls = setup(
        ready([question([field("q0", "Library", "choice", { options: ["zod"] })])], {
          state: "busy",
        }),
      );
      expect(screen.queryByRole("button", { name: /stop/ })).toBeNull();
      await userEvent.type(
        screen.getByRole("textbox", { name: "Message the agent" }),
        "no, do x{Enter}",
      );
      expect(calls.sent).toEqual(["no, do x"]);
    });

    test("an answered question shows what was chosen and no controls", () => {
      setup(
        ready([
          question([field("q0", "Library", "choice", { options: ["zod"] })], {
            outcome: "answered",
            answers: { q0: "zod" },
          }),
        ]),
      );
      expect(screen.getByText("→ zod")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "send answer" })).toBeNull();
    });

    test("the question and a field's description are markdown", () => {
      const library = {
        ...field("q0", "Library", "choice", { options: ["z"] }),
        description: "Use `zod` or **valibot**?",
        options: [{ value: "z", label: "Zod" }],
      };
      setup(ready([{ ...question([library]), message: "Pick a **validator**" } as AcpEntry]));
      expect(screen.getByText("validator", { selector: "strong" })).toBeTruthy();
      expect(screen.getByText("zod", { selector: "code" })).toBeTruthy();
      expect(screen.getByText("valibot", { selector: "strong" })).toBeTruthy();
    });

    test("an answered question reads back the labels the user saw, one line per question", () => {
      const library = {
        ...field("q0", "Library", "multi", { options: ["z", "v"] }),
        description: "Which one do we use?",
        options: [
          { value: "z", label: "Zod" },
          { value: "v", label: "Valibot" },
        ],
      };
      setup(
        ready([
          question([library, field("sure", "Sure?", "boolean")], {
            outcome: "answered",
            answers: { q0: ["z", "v"], sure: true },
          }),
        ]),
      );
      expect(screen.getByText("1. Which one do we use?", { exact: false })).toBeTruthy();
      expect(screen.getByText("→ Zod, Valibot")).toBeTruthy();
      expect(screen.getByText("2. Sure?", { exact: false })).toBeTruthy();
      expect(screen.getByText("→ yes")).toBeTruthy();
    });

    test("a declined or cancelled question says so", () => {
      setup(ready([question([], { outcome: "declined" })]));
      expect(screen.getByText("Declined")).toBeTruthy();
      cleanup();
      setup(ready([question([], { outcome: "cancelled" })]));
      expect(screen.getByText("Cancelled")).toBeTruthy();
    });

    test("a declined question folds, and opening it shows what was asked", async () => {
      setup(ready([question([field("q0", "Library", "text")], { outcome: "declined" })]));
      const summary = screen.getByRole("button", { name: /Declined/ });
      expect(summary.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByText("1. Library", { exact: false })).toBeNull();
      await userEvent.click(summary);
      expect(summary.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("1. Library", { exact: false })).toBeTruthy();
    });
  });

  describe("attaching files with @", () => {
    const picked: Mention = { path: "/w/src/a.ts", label: "src/a.ts" };

    test("an @ that starts a word asks for a file, writes its name and sends the file along", async () => {
      const calls = setup(ready([]), picked);
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "look at @");
      await waitFor(() => expect(box.value).toBe("look at @src/a.ts "));
      expect(document.activeElement).toBe(box);
      await userEvent.keyboard("please{Enter}");
      expect(calls.picks).toBe(1);
      expect(calls.sent).toEqual(["look at @src/a.ts please"]);
      expect(calls.attached).toEqual([["/w/src/a.ts"]]);
    });

    test("giving up leaves the @ as typed text and attaches nothing", async () => {
      const calls = setup(ready([]), null);
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "ping @");
      await waitFor(() => expect(calls.picks).toBe(1));
      expect(box.value).toBe("ping @");
      await waitFor(() => expect(document.activeElement).toBe(box));
      await userEvent.keyboard("{Enter}");
      expect(calls.attached).toEqual([[]]);
    });

    test("an @ inside a word is just text and opens no picker", async () => {
      const calls = setup(ready([]), picked);
      await userEvent.type(screen.getByRole("textbox"), "mail me@");
      expect(calls.picks).toBe(0);
    });

    test("a file whose name was deleted from the text is no longer attached", async () => {
      const calls = setup(ready([]), picked);
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "@");
      await waitFor(() => expect(box.value).toBe("@src/a.ts "));
      await userEvent.clear(box);
      await userEvent.type(box, "never mind{Enter}");
      expect(calls.attached).toEqual([[]]);
    });
  });

  describe("the commands menu", () => {
    const names = () =>
      screen
        .queryAllByRole("button")
        .map((button) => button.getAttribute("aria-label"))
        .filter((label) => label?.startsWith("/"));

    test("each row says whether it is a command, a skill or an MCP prompt", async () => {
      setup(
        ready([], {}, [
          { name: "compact", kind: "command", description: "" },
          { name: "simplify", kind: "skill", description: "" },
          { name: "mcp:docs", kind: "mcp", description: "" },
        ]),
      );
      await userEvent.type(screen.getByRole("textbox"), "/");
      const kindOf = (name: string) =>
        screen
          .getByRole("button", { name })
          .querySelector("[data-icon]")
          ?.getAttribute("aria-label");
      expect(kindOf("/compact")).toBe("command");
      expect(kindOf("/simplify")).toBe("skill");
      expect(kindOf("/mcp:docs")).toBe("MCP prompt");
    });

    test("a lone / lists everything the agent offers, with hints and descriptions", async () => {
      setup(ready([], {}, commands));
      await userEvent.type(screen.getByRole("textbox"), "/");
      expect(names()).toEqual(["/compact", "/context", "/model"]);
      expect(screen.getByText("<name> · Switch model")).toBeTruthy();
    });

    test("typing narrows the list, names that begin with it first", async () => {
      setup(ready([], {}, commands));
      await userEvent.type(screen.getByRole("textbox"), "/co");
      expect(names()).toEqual(["/compact", "/context"]);
      await userEvent.type(screen.getByRole("textbox"), "ntex");
      expect(names()).toEqual(["/context"]);
      await userEvent.type(screen.getByRole("textbox"), "t");
      expect(names()).toEqual([]);
    });

    test("the arrow keys and Enter complete a command without sending it", async () => {
      const calls = setup(ready([], {}, commands));
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "/co{ArrowDown}{Enter}");
      expect(box.value).toBe("/context ");
      expect(calls.sent).toEqual([]);
      await userEvent.type(box, "{Enter}");
      expect(calls.sent).toEqual(["/context"]);
    });

    test("Tab completes the highlighted command and a click picks any", async () => {
      setup(ready([], {}, commands));
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "/{Tab}");
      expect(box.value).toBe("/compact ");
      await userEvent.clear(box);
      await userEvent.type(box, "/");
      await userEvent.click(screen.getByRole("button", { name: "/model" }));
      expect(box.value).toBe("/model ");
    });

    test("ArrowUp wraps to the last command", async () => {
      setup(ready([], {}, commands));
      const box = screen.getByRole("textbox") as HTMLTextAreaElement;
      await userEvent.type(box, "/{ArrowUp}{Enter}");
      expect(box.value).toBe("/model ");
    });

    test("Escape closes the menu and typing opens it again", async () => {
      setup(ready([], {}, commands));
      const box = screen.getByRole("textbox");
      await userEvent.type(box, "/{Escape}");
      expect(names()).toEqual([]);
      await userEvent.type(box, "c");
      expect(names()).toEqual(["/compact", "/context"]);
    });

    test("a slash inside a sentence, or an agent with no commands, opens nothing", async () => {
      setup(ready([], {}, commands));
      await userEvent.type(screen.getByRole("textbox"), "see src/co");
      expect(names()).toEqual([]);
      cleanup();
      setup(ready([]));
      await userEvent.type(screen.getByRole("textbox"), "/");
      expect(names()).toEqual([]);
    });

    test("a complete command name sends on Enter instead of reopening the menu", async () => {
      const calls = setup(ready([], {}, commands));
      await userEvent.type(screen.getByRole("textbox"), "/compact{Enter}");
      expect(calls.sent).toEqual(["/compact"]);
    });
  });

  test("renders the agent's markdown and keeps what the user typed as text", () => {
    setup(
      ready([
        { kind: "message", id: "m1", role: "user", text: "make it **bold**" },
        { kind: "message", id: "m2", role: "agent", text: "Done: **bold** [docs](http://x.test)" },
      ]),
    );
    expect(screen.getAllByText("make it **bold**")[0]).toBeTruthy();
    expect(screen.getByText("bold", { selector: "strong" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "docs" }).getAttribute("href")).toBe("http://x.test");
  });

  test("a Mermaid fence in an agent reply reaches the diagram renderer", async () => {
    setup(
      ready([
        {
          kind: "message",
          id: "m1",
          role: "agent",
          text: "```mermaid\n```",
        },
      ]),
    );
    expect(await screen.findByText("empty mermaid diagram")).toBeTruthy();
  });

  test("an image in the agent's text shows like any markdown image", () => {
    setup(
      ready([
        {
          kind: "message",
          id: "m1",
          role: "agent",
          text: "look ![a chart](http://tracker.test/pixel.png?leak=1)",
        },
      ]),
    );
    expect(screen.getByRole("img", { name: "a chart" })).toBeTruthy();
  });

  test("a permission prompt passes the pressed option to the agent", async () => {
    const calls = setup(ready([permission()], { state: "busy" }));
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(calls.answers).toEqual([["p:1", "no"]]);
  });

  test("an answered permission shows the choice and no buttons", () => {
    setup(ready([permission("yes")]));
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(screen.getByText("Allow once")).toBeTruthy();
  });

  test("a plan lists its steps in order", () => {
    setup(
      ready([
        {
          kind: "plan",
          id: "plan",
          steps: [
            { text: "Find callers", status: "completed", priority: "high" },
            { text: "Rename", status: "pending", priority: "low" },
          ],
        },
      ]),
    );
    const steps = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(steps).toEqual(["Find callers", "Rename"]);
  });

  test("a stopped session says why, keeps its transcript and cannot take a message", () => {
    setup(
      ready([{ kind: "message", id: "m1", role: "user", text: "hello" }], {
        state: "error",
        error: "claude exited (1)",
      }),
    );
    expect(screen.getByText("Claude Agent stopped: claude exited (1)")).toBeTruthy();
    expect(screen.getAllByText("hello")[0]).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(true);
  });
});

describe("pasting an image", () => {
  const png = () =>
    new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });
  const pasteFiles = (files: File[], text = "") =>
    fireEvent.paste(screen.getByLabelText("Message the agent"), {
      clipboardData: { files, getData: () => text },
    });

  test("an image pasted for an agent that takes them waits as a thumbnail and goes with the prompt", async () => {
    const calls = setup(ready([], { canImage: true }));
    pasteFiles([png()]);
    const chip = await screen.findByAltText("Attachment 1");
    expect(chip.getAttribute("src")).toStartWith("data:image/png;base64,");
    await userEvent.type(screen.getByLabelText("Message the agent"), "what is this{Enter}");
    expect(calls.sent).toEqual(["what is this"]);
    expect(calls.images[0]).toEqual([{ mimeType: "image/png", data: "iVBORw==" }]);
    expect(screen.queryByAltText("Attachment 1")).toBeNull();
  });

  test("an image alone can be sent, and a chip can be removed first", async () => {
    const calls = setup(ready([], { canImage: true }));
    pasteFiles([png(), png()]);
    await screen.findByAltText("Attachment 2");
    await userEvent.click(screen.getByRole("button", { name: "Remove image 1" }));
    await userEvent.click(screen.getByRole("button", { name: "send" }));
    expect(calls.sent).toEqual([""]);
    expect(calls.images[0]).toHaveLength(1);
  });

  test("an agent that does not take images ignores the pasted image", () => {
    setup(ready([], {}));
    pasteFiles([png()]);
    expect(screen.queryByAltText("Attachment 1")).toBeNull();
  });

  test("a type the agent is not sent does not attach", async () => {
    setup(ready([], { canImage: true }));
    pasteFiles([new File(["x"], "a.bmp", { type: "image/bmp" })]);
    await waitFor(() => expect(screen.queryByAltText("Attachment 1")).toBeNull());
  });

  test("images the user sent show in their message", () => {
    setup(
      ready([
        {
          kind: "message",
          id: "m1",
          role: "user",
          text: "look",
          images: [{ mimeType: "image/png", data: "iVBORw==" }],
        },
      ]),
    );
    expect(screen.getByAltText("Attachment 1 sent with the message").getAttribute("src")).toBe(
      "data:image/png;base64,iVBORw==",
    );
  });
});
