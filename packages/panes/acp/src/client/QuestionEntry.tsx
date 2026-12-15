import { Button, Icon } from "@pane-ade/ui";
import { type ReactElement, type SyntheticEvent, useState } from "react";
import type { AcpEntry, AcpQuestionField, AcpQuestionReply } from "../shared/index.ts";
import { type QuestionAnswer, QuestionField } from "./QuestionField.tsx";
import { QuestionText } from "./QuestionText.tsx";

type QuestionEntry = Extract<AcpEntry, { kind: "question" }>;

interface Props {
  entry: QuestionEntry;
  onReply(reply: AcpQuestionReply): void;
}

const isEmpty = (answer: QuestionAnswer | undefined): boolean =>
  answer === undefined || answer === "" || (Array.isArray(answer) && answer.length === 0);

function shownAnswer(field: AcpQuestionField, answer: QuestionAnswer): string {
  if (typeof answer === "boolean") return answer ? "yes" : "no";
  const labelOf = (value: string): string =>
    (field.kind === "choice" || field.kind === "multi"
      ? field.options.find((option) => option.value === value)?.label
      : undefined) ?? value;
  return Array.isArray(answer) ? answer.map(labelOf).join(", ") : labelOf(answer);
}

// @unit acp.question-entry Ask the user what the agent asked, and show how it ended
// The send button waits until every required field has an answer. The answers are checked
// again on the server, so a refusal there comes back as one toast and the card stays open.
// A message sent while it waits declines it (the server does that). Once answered, the card
// is the record of the reply. A declined or cancelled one folds to a line the reader can
// open to see what was asked.
export function QuestionEntry({ entry, onReply }: Props): ReactElement {
  const [answers, setAnswers] = useState<Record<string, QuestionAnswer>>({});
  const [opened, setOpened] = useState(false);
  const complete = entry.fields.every((field) => !field.required || !isEmpty(answers[field.key]));
  const send = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (complete) onReply({ action: "accept", answers });
  };
  const change = (key: string, value: QuestionAnswer | undefined): void =>
    setAnswers((now) => {
      const { [key]: _old, ...rest } = now;
      return value === undefined ? rest : { ...rest, [key]: value };
    });
  if (entry.outcome === "declined" || entry.outcome === "cancelled") {
    return (
      <section
        data-pane-ade-slot="acp-question"
        data-outcome={entry.outcome}
        aria-label={`Question: ${entry.message}`}
      >
        <button
          type="button"
          data-pane-ade-slot="acp-question-summary"
          aria-expanded={opened}
          onClick={() => setOpened((now) => !now)}
        >
          <Icon name="circle-help" />
          <span data-pane-ade-slot="acp-question-summary-text">
            {entry.message.split("\n", 1)[0]}
          </span>
          <span>{entry.outcome === "declined" ? "Declined" : "Cancelled"}</span>
          <Icon name={opened ? "chevron-down" : "chevron-right"} />
        </button>
        {opened ? (
          <div data-pane-ade-slot="acp-question-asked">
            {/* @call acp.question-text Render the question's markdown */}
            <QuestionText>{entry.message}</QuestionText>
            {entry.fields.map((field, index) => (
              <div key={field.key} data-pane-ade-slot="acp-question-field">
                <span data-pane-ade-slot="acp-tool-body">
                  {/* @call acp.question-text Render the question's markdown */}
                  <QuestionText>{`${index + 1}\\. ${field.description ?? field.label}`}</QuestionText>
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <section
      data-pane-ade-slot="acp-question"
      data-outcome={entry.outcome ?? "waiting"}
      aria-label={`Question: ${entry.message}`}
    >
      <div data-pane-ade-slot="acp-tool-title">
        <Icon name="circle-help" />
        {/* @call acp.question-text Render the question's markdown */}
        <QuestionText>{entry.message}</QuestionText>
      </div>
      {entry.outcome === undefined ? (
        <form onSubmit={send}>
          {entry.fields.map((field) => (
            <QuestionField
              key={field.key}
              field={field}
              value={answers[field.key]}
              onChange={(value) => change(field.key, value)}
            />
          ))}
          <div data-pane-ade-slot="acp-permission-options">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onReply({ action: "decline" })}
            >
              decline
            </Button>
            <Button type="submit" size="xs" variant="primary" disabled={!complete}>
              send answer
            </Button>
          </div>
        </form>
      ) : (
        // The record of the reply: each question as the agent asked it, its answer below.
        entry.fields
          .flatMap((field) => {
            const answer = entry.answers?.[field.key];
            return answer === undefined ? [] : [{ field, answer }];
          })
          .map(({ field, answer }, index) => (
            <div key={field.key} data-pane-ade-slot="acp-question-field">
              <span data-pane-ade-slot="acp-tool-body">
                {/* The escaped dot keeps "1." from becoming a one-item list. */}
                {/* @call acp.question-text Render the question's markdown */}
                <QuestionText>{`${index + 1}\\. ${field.description ?? field.label}`}</QuestionText>
              </span>
              <span data-pane-ade-slot="acp-question-answer">
                {`→ ${shownAnswer(field, answer)}`}
              </span>
            </div>
          ))
      )}
    </section>
  );
}
