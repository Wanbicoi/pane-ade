import { Badge, Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { DoctorSection } from "./DoctorSection.tsx";
import { buildDoctorModel, doctorBadge } from "./doctor-model.ts";
import type { DoctorState } from "./useDoctorReport.ts";

interface Props {
  state: DoctorState;
  /** True while a report is being read, so the refresh button waits. */
  busy: boolean;
  /** NOTE: Where the pane is served from; the report cannot know the browser's address. */
  uiOrigin: string;
  onRefresh: () => void;
}

// @unit client.doctor-view Draw the doctor report, or why there is none yet (headless)
// What needs attention comes first, then the version and changes, the server, config,
// theme, database, every pane. Loading and a failed read show inline.
export function DoctorView({ state, busy, uiOrigin, onRefresh }: Props): ReactElement {
  // @call client.doctor-model Turn the report into sections and what needs attention
  const model = state.status === "ready" ? buildDoctorModel(state.report, uiOrigin) : null;
  const attention = model?.attention ?? null;
  const badge = doctorBadge(model);

  return (
    <div data-pane-ade-slot="doctor" aria-busy={busy}>
      <div data-pane-ade-slot="doctor-header">
        <Badge variant={badge.variant}>{badge.text}</Badge>
        <span data-pane-ade-slot="doctor-summary">
          {state.status === "ready" ? `pane-ade ${state.report.version}` : "pane-ade"}
        </span>
        <Button variant="ghost" size="xs" disabled={busy} onClick={onRefresh}>
          <Icon name="refresh-cw" />
          Refresh
        </Button>
      </div>
      {state.status === "loading" && (
        <p data-pane-ade-slot="doctor-message" role="status">
          Reading the report…
        </p>
      )}
      {state.status === "error" && (
        <p data-pane-ade-slot="doctor-message" data-state="error" role="alert">
          Could not read the report: {state.message}
        </p>
      )}
      {/* @call client.doctor-section Show one titled group of facts */}
      {attention !== null && <DoctorSection model={attention} />}
      {model?.sections.map((section) => (
        <DoctorSection key={section.id} model={section} />
      ))}
    </div>
  );
}
