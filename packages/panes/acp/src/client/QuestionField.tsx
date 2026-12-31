import { Checkbox, Textarea } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpAnswerValue, AcpQuestionField } from "../shared/index.ts";
import { QuestionText } from "./QuestionText.tsx";

export type QuestionAnswer = AcpAnswerValue;

interface Props {
  field: AcpQuestionField;
  value: QuestionAnswer | undefined;
  onChange(value: QuestionAnswer | undefined): void;
}

// @unit acp.question-field One field of the agent's question: a pick, several picks, text or yes or no
// A pick is a toggle that stays pressed; pressing the pressed one again takes the pick back.
export function QuestionField({ field, value, onChange }: Props): ReactElement {
  const label = field.required ? `${field.label} (required)` : field.label;
  const picked = Array.isArray(value) ? value : [];
  return (
    <div data-pane-ade-slot="acp-question-field">
      {field.kind === "boolean" ? null : <span data-pane-ade-slot="acp-tool-title">{label}</span>}
      {field.kind !== "text" && field.description !== undefined && field.description !== "" && (
        <div data-pane-ade-slot="acp-question-hint">
          {/* @call acp.question-text Render the field's description as markdown */}
          <QuestionText>{field.description}</QuestionText>
        </div>
      )}
      {(field.kind === "choice" || field.kind === "multi") && (
        <fieldset data-pane-ade-slot="acp-question-options" aria-label={field.label}>
          {field.options.map((option) => {
            const pressed =
              field.kind === "multi" ? picked.includes(option.value) : value === option.value;
            return (
              <button
                key={option.value}
                type="button"
                data-pane-ade-slot="acp-question-choice"
                data-described={option.description !== undefined}
                aria-pressed={pressed}
                onClick={() => {
                  if (field.kind === "choice") return onChange(pressed ? undefined : option.value);
                  onChange(
                    pressed ? picked.filter((v) => v !== option.value) : [...picked, option.value],
                  );
                }}
              >
                <span>{option.label}</span>
                {option.description !== undefined && option.description !== "" && (
                  <span data-pane-ade-slot="acp-question-hint">{option.description}</span>
                )}
              </button>
            );
          })}
        </fieldset>
      )}
      {field.kind === "boolean" && (
        // The label beside the box is part of the control: a click on it checks the box too.
        <label data-pane-ade-slot="acp-question-check">
          <Checkbox checked={value === true} onCheckedChange={(on) => onChange(on)} />
          <span>{label}</span>
        </label>
      )}
      {field.kind === "text" && (
        // A text answer can run to several lines, so the box is a textarea that grows with
        // its text and sends on Enter; the agent's description is its placeholder, not a hint above it.
        <Textarea
          autoGrow
          rows={1}
          autoComplete="off"
          placeholder={field.description}
          title={field.description}
          aria-label={field.label}
          inputMode={field.numeric ? "decimal" : "text"}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends the answers, as in a one-line box; Shift+Enter adds a line.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
      )}
    </div>
  );
}
