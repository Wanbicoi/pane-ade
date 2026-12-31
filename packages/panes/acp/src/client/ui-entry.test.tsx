import { afterEach, expect, mock, test } from "bun:test";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { cleanup, render, screen } from "@testing-library/react";
import { z } from "zod";

// A catalog with one part that always throws, to see what a card does with it.
const Note = defineComponent({
  name: "Note",
  description: "A line of text.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p>{props.text}</p>,
});
const Boom = defineComponent({
  name: "Boom",
  description: "Throws while it draws.",
  props: z.object({ text: z.string() }),
  component: () => {
    throw new Error("boom");
  },
});
const Card = defineComponent({
  name: "Card",
  description: "The root.",
  props: z.object({ children: z.array(z.union([Note.ref, Boom.ref])) }),
  component: ({ props, renderNode }) => <div>{renderNode(props.children)}</div>,
});
mock.module("./ui-library.tsx", () => ({
  uiLibrary: createLibrary({ components: [Card, Note, Boom], root: "Card" }),
}));
const { cardReply, UiEntry } = await import("./UiEntry.tsx");

afterEach(cleanup);

const THROWING = (
  <UiEntry
    entry={{
      kind: "ui",
      id: "t:1",
      status: "completed",
      code: 'root = Card([Note("still here"), Boom("x")])',
    }}
  />
);

test("a part that throws is left out and the rest is drawn", () => {
  render(THROWING);
  expect(screen.getByText("still here")).toBeTruthy();
});

test("a card with a part that throws says part of it could not be shown", async () => {
  render(THROWING);
  expect(await screen.findByText("Part of this card could not be shown")).toBeTruthy();
});

test("a click sends the button's text", () => {
  expect(
    cardReply(
      { type: "continue_conversation", params: {}, humanFriendlyMessage: "Merge it" },
      new Map(),
    ),
  ).toBe("Merge it");
});

test("a form's answers follow the text, one line each under the field's label", () => {
  const labels = new Map([
    ["notes/reviewer", "Reviewer"],
    ["notes/areas", "Areas"],
    ["notes/breaking", "Breaking change"],
  ]);
  expect(
    cardReply(
      {
        type: "continue_conversation",
        params: {},
        humanFriendlyMessage: "Write them",
        formName: "notes",
        formState: {
          notes: {
            reviewer: { value: "bob", componentType: "Input" },
            areas: { value: ["acp", "themes"], componentType: "Select" },
            breaking: { value: false, componentType: "Checkbox" },
            other: { value: "x", componentType: "Input" },
          },
        },
      },
      labels,
    ),
  ).toBe("Write them\n\nReviewer: bob\nAreas: acp, themes\nBreaking change: no\nother: x");
});

test("an action with no text sends nothing", () => {
  expect(
    cardReply({ type: "open_url", params: { url: "x" }, humanFriendlyMessage: "" }, new Map()),
  ).toBeUndefined();
});
