import { afterEach, expect, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentLinkContext } from "./link-context.ts";
import { UiEntry } from "./UiEntry.tsx";

afterEach(cleanup);

const card = (code: string) => (
  <UiEntry entry={{ kind: "ui", id: "t:1", status: "completed", code }} />
);

const TABS =
  'root = Card("t", [Tabs([TabItem("One", [Stat("a", "1")]), TabItem("Two", [Stat("b", "2")])])])';

test("tabs open on the first tab", () => {
  render(card(TABS));
  expect(screen.getByRole("tabpanel").textContent).toContain("a1");
});

test("the right arrow selects the next tab", async () => {
  render(card(TABS));
  screen.getByRole("tab", { name: "One" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Two" }).getAttribute("aria-selected")).toBe("true");
});

test("the right arrow moves the focus to the next tab", async () => {
  render(card(TABS));
  screen.getByRole("tab", { name: "One" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Two" }));
});

test("the right arrow shows the next tab's panel", async () => {
  render(card(TABS));
  screen.getByRole("tab", { name: "One" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tabpanel").textContent).toContain("b2");
});

test("an accordion line starts shut", () => {
  render(card('root = Card("t", [Accordion([AccordionItem("Shut", [Tag("hidden")])])])'));
  expect(screen.queryByText("hidden")).toBeNull();
});

test("an accordion line opens to its parts on a click", async () => {
  render(card('root = Card("t", [Accordion([AccordionItem("Shut", [Tag("hidden")])])])'));
  await userEvent.click(screen.getByRole("button", { name: "Shut" }));
  expect(screen.getByText("hidden")).toBeTruthy();
});

const OPEN_LINE = 'root = Card("t", [Accordion([AccordionItem("Open", [Tag("shown")], true)])])';

test("an accordion line the agent marked open starts open", () => {
  render(card(OPEN_LINE));
  expect(screen.getByText("shown")).toBeTruthy();
});

test("an accordion line that starts open closes on a click", async () => {
  render(card(OPEN_LINE));
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(screen.queryByText("shown")).toBeNull();
});

test("a tag shows its text", () => {
  render(card('root = Card("t", [Row([Tag("new", "good")])])'));
  expect(screen.getByText("new")).toBeTruthy();
});

test("a separator draws a line between parts", () => {
  render(card('root = Card("t", [Tag("above"), Separator(), Tag("below")])'));
  expect(screen.getByRole("separator")).toBeTruthy();
});

test("a chart loads when its card draws, with its series named", async () => {
  render(card('root = Card("t", [BarChart(["Mon"], [Series("Added", [3])])])'));
  expect(await screen.findByText("Added")).toBeTruthy();
});

/** A card whose one button opens an address and tells the agent; returns what ran and was sent. */
function openButton() {
  const ran: Record<string, unknown>[] = [];
  const sent: string[] = [];
  const runtime = createTestRuntime([], {
    commands: { "test.web": (args) => ran.push(args ?? {}) },
  });
  seedClientState({
    config: {
      keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
      sections: {
        links: {
          activation: "ctrl-click",
          patterns: [
            {
              pattern: "https?://\\S+",
              panes: ["acp"],
              command: "test.web",
              args: { url: "$text" },
            },
          ],
        },
      },
    },
  });
  render(
    <ClientProvider runtime={runtime}>
      <AgentLinkContext value={{ paneId: "p1", workspaceId: "w1" }}>
        <UiEntry
          entry={{
            kind: "ui",
            id: "t:1",
            status: "completed",
            code: 'root = Card("t", [Button("Open the PR", Action([@OpenUrl("https://example.test/pr/1"), @ToAssistant("Opened it")]))])',
          }}
          onAction={(message) => sent.push(message)}
        />
      </AgentLinkContext>
    </ClientProvider>,
  );
  return { ran, sent };
}

test("an open button runs the link pattern that matches its address", async () => {
  const { ran } = openButton();
  await userEvent.click(screen.getByRole("button", { name: "Open the PR" }));
  expect(ran).toEqual([expect.objectContaining({ url: "https://example.test/pr/1" })]);
});

test("an open button with a message for the agent sends that message too", async () => {
  const { sent } = openButton();
  await userEvent.click(screen.getByRole("button", { name: "Open the PR" }));
  expect(sent).toEqual(["Opened it"]);
});

/** A card with a form of one checkbox; returns the messages its button sends. */
function checkboxForm(): string[] {
  const sent: string[] = [];
  render(
    <UiEntry
      entry={{
        kind: "ui",
        id: "t:1",
        status: "completed",
        code: 'root = Card("t", [Form("f", [Checkbox("agree", "Agree")], [Button("Send")])])',
      }}
      onAction={(message) => sent.push(message)}
    />,
  );
  return sent;
}

test("a click on a checkbox's label checks it", async () => {
  checkboxForm();
  await userEvent.click(screen.getByText("Agree"));
  expect(screen.getByRole("checkbox", { name: "Agree" }).getAttribute("aria-checked")).toBe("true");
});

test("a sent form answers yes for a checked box", async () => {
  const sent = checkboxForm();
  await userEvent.click(screen.getByRole("checkbox", { name: "Agree" }));

  await userEvent.click(screen.getByRole("button", { name: "Send" }));

  expect(sent).toEqual(["Send\n\nAgree: yes"]);
});
