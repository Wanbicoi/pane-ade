import type { ReactElement } from "react";
import type { AcpEntry } from "../shared/index.ts";

type PlanEntry = Extract<AcpEntry, { kind: "plan" }>;

interface Props {
  entry: PlanEntry;
}

// @unit acp.plan-entry Render the agent's plan with the state of each step
export function PlanEntry({ entry }: Props): ReactElement {
  return (
    <ol data-pane-ade-slot="acp-plan" aria-label="Plan">
      {entry.steps.map((step, index) => (
        // NOTE: Two steps may read the same, and a plan is replaced whole, so the place is the identity.
        // biome-ignore lint/suspicious/noArrayIndexKey: steps have no id and never reorder
        <li key={`${index}:${step.text}`} data-status={step.status} data-priority={step.priority}>
          {step.text}
        </li>
      ))}
    </ol>
  );
}
