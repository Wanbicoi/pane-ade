import type { ReactElement } from "react";
import { DoctorView } from "./DoctorView.tsx";
import { useDoctorReport } from "./useDoctorReport.ts";

// @unit client.doctor-pane Show the install's health at a glance (headless)
// Reads `doctor.report` once on open and again on Refresh. The pane only reports:
// nothing in it changes the app.
export function DoctorPane(): ReactElement {
  // @call client.doctor-use-report Read the report, and again on Refresh
  const { state, busy, refresh } = useDoctorReport();
  // @call client.doctor-view Draw the report
  return (
    <DoctorView state={state} busy={busy} uiOrigin={window.location.origin} onRefresh={refresh} />
  );
}
