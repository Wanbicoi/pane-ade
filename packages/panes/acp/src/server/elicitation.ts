import { PaneAdeError } from "@pane-ade/sdk";
import { z } from "zod";
import type { AcpAnswerValue, AcpQuestionField } from "../shared/contract/index.ts";

const option = z.object({
  const: z.string(),
  title: z.string().nullish(),
  description: z.string().nullish(),
});

const described = { title: z.string().nullish(), description: z.string().nullish() };

const property = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("string"),
    ...described,
    oneOf: z.array(option).nullish(),
    enum: z.array(z.string()).nullish(),
  }),
  z.object({ type: z.enum(["number", "integer"]), ...described }),
  z.object({ type: z.literal("boolean"), ...described }),
  z.object({
    type: z.literal("array"),
    ...described,
    items: z.object({ anyOf: z.array(option).nullish(), enum: z.array(z.string()).nullish() }),
  }),
]);

const form = z.object({
  properties: z.record(z.string(), z.unknown()),
  required: z.array(z.string()).nullish(),
});

type Option = AcpQuestionField["options"][number];

function optionsOf(
  titled: ReadonlyArray<z.infer<typeof option>> | null | undefined,
  plain: readonly string[] | null | undefined,
): Option[] {
  if (titled) {
    return titled.map((entry) => ({
      value: entry.const,
      label: entry.title ?? entry.const,
      ...(entry.description ? { description: entry.description } : {}),
    }));
  }
  return (plain ?? []).map((value) => ({ value, label: value }));
}

// @unit acp.parse-question-form Turn the form the agent sends into fields the pane can show
// A choice is a string with `oneOf` or `enum`, a multi-choice an array of them, and
// numbers, booleans and plain strings are the rest. A property of any other kind makes the
// form unusable, so the whole request is declined rather than half shown.
export function parseQuestionForm(requestedSchema: unknown): AcpQuestionField[] | null {
  const parsed = form.safeParse(requestedSchema);
  if (!parsed.success) return null;
  const required = new Set(parsed.data.required ?? []);
  const fields: AcpQuestionField[] = [];
  for (const [key, raw] of Object.entries(parsed.data.properties)) {
    const prop = property.safeParse(raw);
    if (!prop.success) return null;
    const value = prop.data;
    const common = {
      key,
      label: value.title ?? key,
      ...(value.description ? { description: value.description } : {}),
      required: required.has(key),
    };
    if (value.type === "string") {
      const options = optionsOf(value.oneOf, value.enum);
      fields.push({
        ...common,
        kind: options.length > 0 ? "choice" : "text",
        numeric: false,
        options,
      });
    } else if (value.type === "array") {
      const options = optionsOf(value.items.anyOf, value.items.enum);
      fields.push({ ...common, kind: "multi", numeric: false, options });
    } else if (value.type === "boolean") {
      fields.push({ ...common, kind: "boolean", numeric: false, options: [] });
    } else {
      fields.push({ ...common, kind: "text", numeric: true, options: [] });
    }
  }
  return fields;
}

type Answer = AcpAnswerValue;

interface FoldedAnswers {
  content: Record<string, string | number | boolean | string[]>;
  shown: Record<string, Answer>;
}

// @unit acp.check-question-answers Check the user's answers against the form before the agent sees them
// An answer must be for a field the form has, one of its options, and present when the
// field is required. An optional field left empty is simply left out.
export function checkQuestionAnswers(
  fields: readonly AcpQuestionField[],
  answers: Readonly<Record<string, Answer>>,
): FoldedAnswers {
  const known = new Set(fields.map((field) => field.key));
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) throw new PaneAdeError(`the question has no field "${key}"`);
  }
  const content: FoldedAnswers["content"] = {};
  const shown: FoldedAnswers["shown"] = {};
  for (const field of fields) {
    const answer = answers[field.key];
    const empty =
      answer === undefined || answer === "" || (Array.isArray(answer) && answer.length === 0);
    if (empty) {
      if (field.required) throw new PaneAdeError(`"${field.label}" needs an answer`);
      continue;
    }
    const offered = new Set(field.options.map((entry) => entry.value));
    if (field.kind === "boolean") {
      if (typeof answer !== "boolean") throw new PaneAdeError(`"${field.label}" is yes or no`);
      content[field.key] = answer;
      shown[field.key] = answer;
    } else if (field.kind === "multi") {
      if (!Array.isArray(answer)) throw new PaneAdeError(`"${field.label}" takes a list`);
      const unknown = answer.find((value) => !offered.has(value));
      if (unknown !== undefined)
        throw new PaneAdeError(`"${unknown}" is not an option of "${field.label}"`);
      content[field.key] = answer;
      shown[field.key] = answer;
    } else if (typeof answer !== "string") {
      throw new PaneAdeError(`"${field.label}" takes text`);
    } else if (field.kind === "choice") {
      if (!offered.has(answer))
        throw new PaneAdeError(`"${answer}" is not an option of "${field.label}"`);
      content[field.key] = answer;
      shown[field.key] = answer;
    } else if (field.numeric) {
      const number = Number(answer);
      if (!Number.isFinite(number)) throw new PaneAdeError(`"${field.label}" takes a number`);
      content[field.key] = number;
      shown[field.key] = answer;
    } else {
      content[field.key] = answer;
      shown[field.key] = answer;
    }
  }
  return { content, shown };
}
