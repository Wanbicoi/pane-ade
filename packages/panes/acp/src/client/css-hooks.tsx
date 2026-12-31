import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { Button, Icon, seedClientState, Textarea } from "@pane-ade/ui";
import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpImage,
  AcpModes,
  AcpStatus,
  AcpSubagent,
  AcpUsage,
} from "../shared/index.ts";
import { AcpPaneView } from "./AcpPaneView.tsx";
import { ActivityGroup } from "./ActivityGroup.tsx";
import { ActivityRow } from "./ActivityRow.tsx";
import { AgentImageButton } from "./AgentImageButton.tsx";
import { CommandMenu } from "./CommandMenu.tsx";
import { ConfigOptionPicker } from "./ConfigOptionPicker.tsx";
import { ImageChips } from "./ImageChips.tsx";
import { imageSource } from "./image.ts";
import { ModePicker } from "./ModePicker.tsx";
import { SubagentView } from "./SubagentView.tsx";
import { subagentViewState } from "./subagent-state.ts";
import type { AcpViewState } from "./view-state.ts";

const noop = () => {};

const pixel: AcpImage = {
  mimeType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFUlEQVR4nGP8z8Dwn4GBgYGJAQoAHhgCAh6X4CYAAAAASUVORK5CYII=",
};

type RunTool = Extract<AcpEntry, { kind: "tool" }>;

const imageTool: RunTool = {
  kind: "tool",
  id: "image:1",
  title: "Generate a cabin illustration",
  toolKind: "execute",
  status: "completed",
  content: [{ type: "image", image: pixel }],
  paths: [],
};

const runTools: [RunTool, RunTool, RunTool, RunTool] = [
  {
    kind: "tool",
    id: "r:1",
    title: "Read src/helper.ts",
    toolKind: "read",
    status: "completed",
    content: [{ type: "text", text: "export function oldName() {}" }],
    paths: ["src/helper.ts"],
  },
  {
    kind: "tool",
    id: "r:2",
    title: "Edit src/helper.ts",
    toolKind: "edit",
    status: "completed",
    content: [
      {
        type: "diff",
        path: "src/helper.ts",
        oldText: "a\nb\noldName\nc\nd\ne\nf\ng\nh\ni",
        newText: "a\nb\nnewName\nc\nd\ne\nf\ng\nh\ni\nj",
      },
    ],
    paths: ["src/helper.ts"],
  },
  {
    kind: "tool",
    id: "r:3",
    title: "Search for oldName",
    toolKind: "search",
    status: "failed",
    content: [],
    paths: ["src"],
  },
  {
    kind: "tool",
    id: "r:4",
    title: "bun test",
    toolKind: "execute",
    status: "in_progress",
    content: [{ type: "terminal", terminalId: "term-1" }],
    paths: [],
  },
];

const view = (state: AcpViewState, subagents: AcpSubagent[] = []) => (
  <AcpPaneView
    paneId="css-hooks"
    state={state}
    focused={false}
    onSend={noop}
    onPickFile={async () => null}
    onCancel={noop}
    onUnqueue={noop}
    onSendNow={noop}
    onAnswer={noop}
    onReplyQuestion={noop}
    onSetMode={noop}
    onSetConfig={noop}
    onRestart={noop}
    subagents={subagents}
    onOpenSubagent={noop}
  />
);

const modes: AcpModes = {
  current: "default",
  available: [
    { id: "default", name: "Default", description: "Ask before editing" },
    { id: "acceptEdits", name: "Accept edits" },
    { id: "plan", name: "Plan" },
  ],
};

const ready = (
  status: Partial<AcpStatus>,
  entries: AcpEntry[],
  withModes: AcpModes | null = null,
  usage: AcpUsage | null = null,
  options: AcpConfigOption[] = [],
): AcpViewState => ({
  kind: "ready",
  status: { state: "ready", resumed: false, agent: "Claude Agent", ...status },
  entries,
  commands: [],
  modes: withModes,
  configOptions: options,
  usage,
});

const sessionOptions: AcpConfigOption[] = [
  {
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
  },
  {
    id: "effort",
    name: "Effort",
    category: "thought_level",
    type: "select",
    current: "high",
    values: [
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ],
  },
  {
    id: "mode",
    name: "Mode",
    category: "mode",
    type: "select",
    current: "default",
    values: [
      { value: "default", name: "Default" },
      { value: "plan", name: "Plan" },
    ],
  },
];

const conversation: AcpEntry[] = [
  { kind: "message", id: "m1", role: "user", text: "Rename the helper and run the tests." },
  { kind: "message", id: "m2", role: "thought", text: "I should find where it is used first." },
  {
    kind: "plan",
    id: "plan",
    steps: [
      { text: "Find the helper's callers", status: "completed", priority: "high" },
      { text: "Rename it", status: "in_progress", priority: "high" },
      { text: "Run the tests", status: "pending", priority: "medium" },
    ],
  },
  {
    kind: "tool",
    id: "t:1",
    title: "Edit src/helper.ts",
    toolKind: "edit",
    status: "completed",
    content: [
      {
        type: "diff",
        path: "src/helper.ts",
        oldText: "export function oldName() {}",
        newText: "export function newName() {}",
      },
    ],
    paths: ["src/helper.ts"],
  },
  {
    kind: "tool",
    id: "t:2",
    title: "Read src/index.ts",
    toolKind: "read",
    status: "completed",
    content: [{ type: "text", text: "export * from './helper';" }],
    paths: ["src/index.ts"],
  },
  {
    kind: "tool",
    id: "t:5",
    title: "Search for the helper",
    toolKind: "search",
    status: "pending",
    content: [],
    paths: ["src/a.ts", "src/b.ts"],
  },
  {
    kind: "tool",
    id: "t:3",
    title: "bun test",
    toolKind: "execute",
    status: "in_progress",
    content: [{ type: "terminal", terminalId: "term-1" }],
    paths: [],
  },
  {
    kind: "tool",
    id: "t:4",
    title: "bun run lint",
    toolKind: "execute",
    status: "failed",
    content: [{ type: "terminal", terminalId: "term-2" }],
    paths: [],
  },
  {
    kind: "message",
    id: "m3",
    role: "agent",
    text: "Renamed `oldName` to `newName`.\n\n- updated 3 callers\n- tests are **running**\n\n```ts\nnewName();\n```",
  },
  { kind: "message", id: "m4", role: "error", text: "The agent stopped answering." },
];

const menuCommands: AcpCommand[] = [
  { name: "compact", kind: "command", description: "Compact the conversation" },
  { name: "simplify", kind: "skill", description: "Review the changed code" },
  { name: "mcp:docs:search", kind: "mcp", description: "Search the docs" },
  { name: "model", kind: "command", description: "Switch model", hint: "<name>" },
];

const permission = (outcome?: string): AcpEntry => ({
  kind: "permission",
  id: "p:1",
  title: "Run `rm -rf dist`",
  options: [
    { id: "yes", name: "Allow once", kind: "allow_once" },
    { id: "no", name: "Reject", kind: "reject_once" },
  ],
  ...(outcome === undefined ? {} : { outcome }),
});

const questionFields = [
  {
    key: "q0",
    label: "Library",
    description: "Which one should the new code use?",
    kind: "choice" as const,
    numeric: false,
    required: true,
    options: [
      { value: "zod", label: "zod", description: "schemas that infer types" },
      { value: "valibot", label: "valibot" },
    ],
  },
  {
    key: "q1",
    label: "Checks",
    kind: "multi" as const,
    numeric: false,
    required: false,
    options: [
      { value: "lint", label: "lint" },
      { value: "types", label: "types" },
    ],
  },
  {
    key: "q2",
    label: "Other",
    kind: "text" as const,
    numeric: false,
    required: false,
    options: [],
  },
  {
    key: "q3",
    label: "Also update the docs",
    kind: "boolean" as const,
    numeric: false,
    required: false,
    options: [],
  },
];

const question = (more: Partial<Extract<AcpEntry, { kind: "question" }>> = {}): AcpEntry => ({
  kind: "question",
  id: "q:1",
  message: "Which library should I use?",
  fields: questionFields,
  ...more,
});

const subagentRunning: AcpSubagent = {
  sessionId: "child-1",
  parentSessionId: "s1",
  title: "Find the callers",
  description: "Searches the repo for every caller of `parseConfig`.",
  state: "running",
  cancellable: true,
  configOptions: [
    {
      id: "model",
      type: "select",
      name: "Model",
      current: "haiku",
      values: [{ value: "haiku", name: "Haiku" }],
    },
  ],
  cwd: "/work/app",
};

const subagentIdle: AcpSubagent = {
  sessionId: "child-2",
  parentSessionId: "s1",
  title: "Review the diff",
  state: "idle",
  cancellable: false,
  configOptions: [],
};

const subagentConversation: AcpEntry[] = [
  { kind: "message", id: "c1", role: "user", text: "List the callers in src." },
  { kind: "message", id: "c2", role: "agent", text: "Three callers: `load`, `save` and `watch`." },
];

/** A card of every part the agent may use for a review. */
const reviewCard = [
  'root = Card("Review: rename-helper", [verdict, risk, broken, tags, stats, findings, files, sep, steps, tabs, more, shots, next])',
  'tags = Row([Tag("refactor"), Tag("tests pass", "good"), Tag("docs", "warn"), Tag("windows", "bad")])',
  "sep = Separator()",
  'steps = Steps([StepsItem("Rename", undefined, "done"), StepsItem("Run the tests", "38 of 40", "active"), StepsItem("Windows CI", undefined, "failed"), StepsItem("Merge", undefined, "pending")])',
  'tabs = Tabs([TabItem("Churn", [churn]), TabItem("Notes", [Text("Two small notes.")])])',
  'more = Accordion([AccordionItem("Why `save` runs twice", [Text("The retry wraps the whole call.")], true), AccordionItem("Callers", [List([ListItem("`load`"), ListItem("`save`")])])])',
  'shots = Gallery([Image("shots/before.png", "Before"), Image("shots/after.png", "After")])',
  'verdict = Callout("Ready to merge", "Two small notes below.", "good")',
  'risk = Callout("One risky call", "`save` now runs twice on retry.", "warn")',
  'broken = Callout("Tests fail on Windows", undefined, "bad")',
  'stats = Row([Stat("Files", "4"), Stat("Tests", "38 passed", "good"), Stat("Notes", "2", "warn")])',
  'findings = List([ListItem("Rename is complete", "Every caller uses `newName`."), ListItem("Docs mention the old name", "See ./docs/helper.md:12 and `oldName()`.")])',
  'files = Table(["File", "Lines"], [["src/helper.ts", 12], ["src/load.ts", 3]])',
  'churn = BarChart(["Mon", "Tue", "Wed"], [Series("Added", [12, 30, 8]), Series("Removed", [4, 9, 2])])',
  'next = Row([Button("Merge", Action([@ToAssistant("Merge it")]), "primary"), Button("Fix the docs first"), Button("Drop it", undefined, "danger")])',
].join("\n");

/** A card that asks for answers: every field kind and the button that sends them. */
const formCard = [
  'root = Card("Release notes", [Text("Fill in what the notes need."), form])',
  'form = Form("notes", [Input("title", "Title", "One line"), Textarea("body", "Body"), Checkbox("breaking", "Breaking change"), Select("area", "Area", ["acp", "layout", "themes"])], [Button("Write them", undefined, "primary")])',
].join("\n");

export const acpCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "acp",
    title: "A chat with subagents",
    about: "A dropdown in the composer's config row lists each subagent with its state.",
    render: () => view(ready({}, []), [subagentRunning, subagentIdle]),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A subagent opened in its block",
    about: "The message the chat sent a subagent, with its direction and the viewer's button.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <div data-pane-ade-slot="acp-transcript">
          <ul data-pane-ade-slot="acp-activity-list" aria-label="Actions">
            <ActivityRow
              call={{
                kind: "subagent",
                entry: {
                  kind: "subagent",
                  id: "m:sent-2",
                  sessionId: "child-1",
                  direction: "sent",
                  text: "Find every caller of `parseConfig` in src.",
                },
                title: "Find the callers",
                running: true,
              }}
              open
              onToggle={noop}
              onOpenSubagent={noop}
            />
          </ul>
        </div>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A chat's messages with its subagent",
    about:
      "The prompt the chat sent a subagent, and its reply: each is a collapsible row like a tool call, and opens to a button that opens the subagent's viewer.",
    render: () =>
      view(
        ready({}, [
          {
            kind: "subagent",
            id: "m:sent-1",
            sessionId: "child-1",
            direction: "sent",
            text: "Find every caller of parseConfig in src.",
          },
          {
            kind: "subagent",
            id: "m:reply-1",
            sessionId: "child-1",
            direction: "received",
            text: "Three callers: load, save and watch.",
          },
        ]),
        [subagentRunning],
      ),
  },
  {
    kind: "pane",
    name: "subagent",
    title: "A running subagent that can be stopped",
    about: "Its state, title, description, working directory, transcript and a stop button.",
    render: () => (
      <SubagentView
        paneId="css-hooks-subagent"
        state={subagentViewState(subagentRunning, subagentConversation)}
        onCancel={noop}
      />
    ),
  },
  {
    kind: "pane",
    name: "subagent",
    title: "An idle subagent with no stop",
    about: "A subagent that did not advertise a cancel shows no stop button.",
    render: () => (
      <SubagentView
        paneId="css-hooks-subagent"
        state={subagentViewState(subagentIdle, [])}
        onCancel={noop}
      />
    ),
  },
  {
    kind: "pane",
    name: "subagent",
    title: "A subagent that is gone",
    about: "The chat that ran it has ended.",
    render: () => (
      <SubagentView
        paneId="css-hooks-subagent"
        state={subagentViewState(undefined, [])}
        onCancel={noop}
      />
    ),
  },
  {
    kind: "pane",
    name: "subagent",
    title: "A subagent with no messages yet",
    about: "Its transcript is a note until the subagent says something.",
    render: () => (
      <SubagentView
        paneId="css-hooks-subagent"
        state={subagentViewState({ ...subagentRunning, cancellable: false }, [])}
        onCancel={noop}
      />
    ),
  },
  {
    kind: "pane",
    name: "subagent",
    title: "A subagent that needs the user",
    about: "Its state badge takes the warning tone, since it waits for an answer.",
    render: () => (
      <SubagentView
        paneId="css-hooks-subagent"
        state={subagentViewState(
          { ...subagentRunning, state: "requires_action", cancellable: false },
          subagentConversation,
        )}
        onCancel={noop}
      />
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Starting the agent",
    about: "The session has not answered yet.",
    render: () => view({ kind: "loading" }),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The session failed to start",
    render: () => view({ kind: "error", message: "could not start claude: not found" }),
  },
  { kind: "pane", name: "acp", title: "An empty conversation", render: () => view(ready({}, [])) },
  {
    kind: "pane",
    name: "acp",
    title: "A conversation in every state",
    about: "Messages, a plan, tool calls (done, running, failed), a diff and a terminal.",
    render: () => view(ready({ state: "busy", resumed: true }, conversation, modes)),
  },
  {
    kind: "pane",
    name: "acp",
    title: "An agent reply with a wide Markdown table",
    about:
      "Long cell text wraps inside the chat; a table with many columns can still scroll sideways.",
    render: () =>
      view(
        ready({}, [
          {
            kind: "message",
            id: "table",
            role: "agent",
            text: "| Feature | Capability |\n| --- | --- |\n| Links | Yes; file links and configured ACP link actions have pane specific behavior |\n| Code highlighting | Yes, through the shared Markdown renderer |",
          },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Cards the agent showed",
    about:
      "A review card (a callout per tone, stats, a list, a table, a bar chart, buttons) and a form card, then one still being drawn.",
    render: () =>
      view(
        ready({}, [
          { kind: "message", id: "m1", role: "user", text: "Review the branch." },
          { kind: "ui", id: "t:card-1", status: "completed", code: reviewCard },
          { kind: "ui", id: "t:card-2", status: "completed", code: formCard },
          { kind: "ui", id: "t:card-3", status: "in_progress", code: "" },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The agent's session options",
    about: "A picker per option the agent offers: model, effort and mode, each with its value.",
    render: () => view(ready({}, [], modes, null, sessionOptions)),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A long conversation: the rail of the user's messages",
    about:
      "One dot per message the user wrote, on the right edge; hovering the rail enlarges the dots and shows the message.",
    render: () =>
      view(
        ready({}, [
          { kind: "message", id: "m1", role: "user", text: "Find where the helper is used." },
          { kind: "message", id: "m2", role: "agent", text: "It is used in two places." },
          { kind: "message", id: "m3", role: "user", text: "Rename it and run the tests." },
          { kind: "message", id: "m4", role: "agent", text: "Done." },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The agent is thinking",
    about: "The latest thought opens as it streams and can be collapsed by the reader.",
    render: () =>
      view(
        ready({ state: "busy" }, [
          { kind: "message", id: "m1", role: "thought", text: "I should inspect the code first." },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Working, with messages queued",
    about:
      "Messages written while the agent works wait above the box, each with send now and remove.",
    render: () =>
      view(
        ready({ state: "busy", queued: [{ id: "q1", text: "Also update the README." }] }, [
          { kind: "message", id: "m1", role: "user", text: "Rename the helper." },
          { ...runTools[2], status: "in_progress" },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Working: the latest action",
    about:
      "While the agent works its tool calls are one line, the count, with the latest action below it.",
    render: () =>
      view(
        ready({ state: "busy" }, [
          { kind: "message", id: "m1", role: "user", text: "Find where the helper is used." },
          { ...runTools[0], status: "completed" },
          { ...runTools[2], status: "in_progress" },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A run of actions, closed",
    about: "After the turn the run is a summary: its count, what failed, and the files edited.",
    render: () =>
      view(
        ready({}, [
          { kind: "message", id: "m1", role: "user", text: "Rename the helper and run the tests." },
          ...runTools,
          { kind: "message", id: "m2", role: "agent", text: "Renamed it; one test failed." },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A link in the agent's reply",
    about:
      "A configured link pattern that lists the acp pane underlines its matches in the agent's text; Ctrl/Cmd-click opens one.",
    seed: () =>
      seedClientState({
        config: {
          keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
          sections: {
            links: {
              patterns: [{ pattern: "[a-z/]+\\.ts", panes: ["acp"], command: "editor.openLink" }],
            },
          },
        },
      }),
    render: () =>
      view(
        ready({}, [
          { kind: "message", id: "m1", role: "agent", text: "The helper is in src/helper.ts." },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Scrolled up, the button back to the bottom",
    about: "Shown only while the reader is above the end of the conversation.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <div data-pane-ade-slot="acp-transcript-frame">
          <div data-pane-ade-slot="acp-transcript" />
          <div data-pane-ade-slot="acp-scroll-bottom">
            <Button size="icon" variant="ghost" aria-label="Scroll to bottom">
              <Icon name="arrow-down" />
            </Button>
          </div>
        </div>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A run of actions, opened",
    about: "Each call is a line; the last one is open only while it runs.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <div data-pane-ade-slot="acp-transcript">
          <ActivityGroup
            calls={[runTools[0], runTools[1], runTools[2], runTools[3]]}
            live={false}
            initiallyOpen
            onOpenSubagent={noop}
          />
        </div>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Calls opened one by one",
    about: "An edit's diff with its folded context, a search with its paths, a running command.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <div data-pane-ade-slot="acp-transcript">
          <ul data-pane-ade-slot="acp-activity-list" aria-label="Actions">
            <ActivityRow call={runTools[1]} open onToggle={noop} onOpenSubagent={noop} />
            <ActivityRow
              call={{
                ...runTools[2],
                title: "Search for the helper",
                paths: ["src/a.ts", "src/b.ts"],
              }}
              open
              onToggle={noop}
              onOpenSubagent={noop}
            />
            <ActivityRow call={runTools[3]} open onToggle={noop} onOpenSubagent={noop} />
          </ul>
        </div>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The agent asks a question",
    about:
      "A required choice, a multiple choice and a free-text box; the agent waits for the answer.",
    render: () => view(ready({ state: "busy" }, [question()])),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A question answered",
    render: () =>
      view(
        ready({}, [
          question({
            outcome: "answered",
            answers: { q0: "zod", q1: ["lint", "types"], q2: "soon" },
          }),
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A question declined",
    about: "Folded to one line; the reader opens it to see what was asked.",
    render: () => view(ready({}, [question({ outcome: "declined" })])),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A declined question opened",
    about: "The summary's chevron points down and the card lists the questions that were asked.",
    render: () => (
      <section data-pane-ade-slot="acp-question" data-outcome="declined">
        <button type="button" data-pane-ade-slot="acp-question-summary" aria-expanded={true}>
          <Icon name="circle-help" />
          <span data-pane-ade-slot="acp-question-summary-text">Which library should I use?</span>
          <span>Declined</span>
          <Icon name="chevron-down" />
        </button>
        <div data-pane-ade-slot="acp-question-asked">
          <p>Which library should I use?</p>
          <div data-pane-ade-slot="acp-question-field">
            <span data-pane-ade-slot="acp-tool-body">1. Which one should the new code use?</span>
          </div>
        </div>
      </section>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The config row in the composer",
    about:
      "The usage and the option pickers sit under the box, in its second line, with stop and send at the end; " +
      "on a narrow pane the row scrolls sideways instead of collapsing.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <form data-pane-ade-slot="acp-composer">
          <Textarea rows={1} aria-label="Message the agent" defaultValue="Refactor the parser" />
          <div data-pane-ade-slot="acp-composer-bar">
            <div data-pane-ade-slot="acp-config">
              <span title="42,000 of 200,000 tokens in the context window (21%)">42k / 200k</span>
              <div data-pane-ade-slot="acp-config-pickers">
                <ConfigOptionPicker options={sessionOptions} disabled={false} onPick={noop} />
                <ModePicker modes={modes} disabled={false} onPick={noop} />
              </div>
            </div>
            <Button type="button" variant="outline" aria-label="stop">
              <Icon name="square" />
            </Button>
            <Button type="submit" variant="primary" aria-label="send">
              <Icon name="send" />
            </Button>
          </div>
        </form>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The context usage on the status line",
    about:
      "The agent reported 42k of a 200k window; hovering the status text gives the exact counts.",
    render: () => view(ready({}, [], null, { used: 42_000, size: 200_000 })),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The commands menu",
    about: "Typing / lists the agent's commands; the second row is the one the keys are on.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <CommandMenu commands={menuCommands} active={1} onPick={noop} />
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "Images pasted into the composer",
    about: "Each waits as a thumbnail with a button that drops it; the agent takes images.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <form data-pane-ade-slot="acp-composer">
          <ImageChips images={[pixel, pixel]} onRemove={noop} />
        </form>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A message sent with an image",
    render: () =>
      view(
        ready({}, [
          { kind: "message", id: "m1", role: "user", text: "What is wrong here?", images: [pixel] },
          { kind: "message", id: "m2", role: "agent", text: "The button is clipped." },
        ]),
      ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "An image returned by a tool",
    about: "A completed image result stays visible below its action summary.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <ActivityGroup calls={[imageTool]} live={false} onOpenSubagent={noop} />
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "An image the agent showed",
    about: "A small image in the agent's reply is a button; a click opens it in the image viewer.",
    render: () => (
      <div data-pane-ade-slot="acp-pane">
        <div data-pane-ade-slot="acp-transcript">
          <div data-pane-ade-slot="acp-message" data-role="agent" data-entry-id="m1">
            <AgentImageButton src={imageSource(pixel)} label="the chart" onOpen={noop} />
          </div>
        </div>
      </div>
    ),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A permission prompt waits",
    render: () => view(ready({ state: "busy" }, [permission()])),
  },
  {
    kind: "pane",
    name: "acp",
    title: "A permission prompt answered",
    render: () => view(ready({}, [permission("yes")])),
  },
  {
    kind: "pane",
    name: "acp",
    title: "The agent stopped",
    render: () =>
      view(
        ready({ state: "error", error: "claude exited (1)" }, [
          { kind: "message", id: "m1", role: "user", text: "hello" },
        ]),
      ),
  },
];
