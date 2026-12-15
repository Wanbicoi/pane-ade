import { describe, expect, test } from "bun:test";
import { checkQuestionAnswers, parseQuestionForm } from "./elicitation.ts";

const adapterForm = {
  type: "object",
  properties: {
    question_0: {
      type: "string",
      title: "Library",
      description: "Which library?",
      oneOf: [
        { const: "zod", title: "zod", description: "schemas" },
        { const: "valibot", title: "valibot" },
      ],
    },
    question_0_custom: { type: "string", title: "Other", description: "Type your own answer" },
    question_1: {
      type: "array",
      title: "Features",
      items: {
        anyOf: [
          { const: "a", title: "A" },
          { const: "b", title: "B" },
        ],
      },
    },
  },
};

describe("parseQuestionForm", () => {
  test("reads the adapter's single choice, custom answer and multi choice", () => {
    expect(parseQuestionForm(adapterForm)).toEqual([
      {
        key: "question_0",
        label: "Library",
        description: "Which library?",
        kind: "choice",
        numeric: false,
        required: false,
        options: [
          { value: "zod", label: "zod", description: "schemas" },
          { value: "valibot", label: "valibot" },
        ],
      },
      {
        key: "question_0_custom",
        label: "Other",
        description: "Type your own answer",
        kind: "text",
        numeric: false,
        required: false,
        options: [],
      },
      {
        key: "question_1",
        label: "Features",
        kind: "multi",
        numeric: false,
        required: false,
        options: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ],
      },
    ]);
  });

  test("reads plain enums, booleans, numbers and required keys", () => {
    const fields = parseQuestionForm({
      properties: {
        level: { type: "string", enum: ["low", "high"] },
        confirm: { type: "boolean", title: "Sure?" },
        count: { type: "integer" },
        tags: { type: "array", items: { enum: ["x"] } },
      },
      required: ["level"],
    });
    expect(fields?.map((field) => [field.key, field.kind, field.numeric, field.required])).toEqual([
      ["level", "choice", false, true],
      ["confirm", "boolean", false, false],
      ["count", "text", true, false],
      ["tags", "multi", false, false],
    ]);
    expect(fields?.[0]?.options).toEqual([
      { value: "low", label: "low" },
      { value: "high", label: "high" },
    ]);
    expect(fields?.[2]?.label).toBe("count");
  });

  test("a form it cannot show, or that is not a form, is unusable", () => {
    expect(parseQuestionForm({ properties: { x: { type: "object" } } })).toBeNull();
    expect(parseQuestionForm({ properties: { x: { type: "string" } }, required: "x" })).toBeNull();
    expect(parseQuestionForm("not a form")).toBeNull();
    expect(parseQuestionForm(undefined)).toBeNull();
  });

  test("a form with no fields is a form with nothing to ask", () => {
    expect(parseQuestionForm({ properties: {} })).toEqual([]);
  });
});

describe("checkQuestionAnswers", () => {
  const fields = parseQuestionForm({
    properties: {
      pick: { type: "string", oneOf: [{ const: "a", title: "A" }] },
      many: {
        type: "array",
        items: {
          anyOf: [
            { const: "x", title: "X" },
            { const: "y", title: "Y" },
          ],
        },
      },
      note: { type: "string" },
      sure: { type: "boolean" },
      n: { type: "number" },
    },
    required: ["pick"],
  });
  if (!fields) throw new Error("fixture form must parse");

  test("a valid set of answers goes back with numbers as numbers", () => {
    const folded = checkQuestionAnswers(fields, {
      pick: "a",
      many: ["x", "y"],
      note: "hi",
      sure: true,
      n: "4.5",
    });
    expect(folded.content).toEqual({ pick: "a", many: ["x", "y"], note: "hi", sure: true, n: 4.5 });
    expect(folded.shown.n).toBe("4.5");
  });

  test("an optional field left empty is left out", () => {
    expect(checkQuestionAnswers(fields, { pick: "a", many: [], note: "" }).content).toEqual({
      pick: "a",
    });
  });

  test("a required field with no answer is refused", () => {
    expect(() => checkQuestionAnswers(fields, { note: "hi" })).toThrow('"pick" needs an answer');
  });

  test("an option the form did not offer is refused, for a choice and a list", () => {
    expect(() => checkQuestionAnswers(fields, { pick: "z" })).toThrow("not an option");
    expect(() => checkQuestionAnswers(fields, { pick: "a", many: ["x", "z"] })).toThrow(
      '"z" is not an option',
    );
  });

  test("a field the form does not have is refused", () => {
    expect(() => checkQuestionAnswers(fields, { pick: "a", extra: "x" })).toThrow(
      'no field "extra"',
    );
  });

  test("an answer of the wrong kind is refused", () => {
    expect(() => checkQuestionAnswers(fields, { pick: "a", sure: "yes" })).toThrow("yes or no");
    expect(() => checkQuestionAnswers(fields, { pick: "a", many: "x" })).toThrow("takes a list");
    expect(() => checkQuestionAnswers(fields, { pick: "a", n: "many" })).toThrow("takes a number");
    expect(() => checkQuestionAnswers(fields, { pick: ["a"] })).toThrow("takes text");
  });
});
