import type { ReactElement } from "react";
import type { DoctorSectionModel } from "./doctor-model.ts";

interface Props {
  model: DoctorSectionModel;
}

// @unit client.doctor-section One titled group of facts, marked ok, warn or error (headless)
// `data-state` is the worst line in the group; a line that needs attention carries
// `data-level`, so a theme colours both without the pane choosing a colour.
export function DoctorSection({ model }: Props): ReactElement {
  const titleId = `doctor-${model.id}`;
  return (
    <section
      data-pane-ade-slot="doctor-section"
      data-section={model.id}
      data-state={model.state}
      aria-labelledby={titleId}
    >
      <h3 data-pane-ade-slot="doctor-section-title" id={titleId}>
        {model.title}
      </h3>
      <dl>
        {model.lines.map((line) => (
          <div key={line.key} data-pane-ade-slot="doctor-row" data-level={line.level}>
            <dt data-pane-ade-slot="doctor-label">{line.label}</dt>
            <dd data-pane-ade-slot="doctor-value">{line.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
