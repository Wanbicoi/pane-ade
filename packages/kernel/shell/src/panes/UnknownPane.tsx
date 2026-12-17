import { type DoctorReport, trpcQuery } from "@pane-ade/ui";
import { type ReactElement, useEffect, useState } from "react";

type PanePackageEntry = DoctorReport["panes"][number];

export const UNKNOWN_PANE_ICON = "puzzle";

// @unit client.unknown-pane Show a placeholder for a pane type no pane provides
// A refused user pane never registers its types, so the placeholder cannot tell which one
// served this pane. It lists every user pane that did not load with the reason, which is
// where a contract mismatch shows.
export function UnknownPane({ type }: { type: string }): ReactElement {
  const [refused, setRefused] = useState<readonly PanePackageEntry[]>([]);
  useEffect(() => {
    let mounted = true;
    const read = async () => {
      try {
        const report = await trpcQuery("doctor.report");
        const failed = report.panes.filter((pane) => pane.source === "user" && !pane.loaded);
        if (mounted) setRefused(failed);
      } catch {
        // No server to ask (the css-hooks scenario, a dropped connection): the static hint stays.
      }
    };
    void read();
    return () => {
      mounted = false;
    };
  }, []);
  return (
    <div data-pane-ade-slot="unknown-pane">
      <div data-pane-ade-slot="unknown-inner">
        <p data-pane-ade-slot="unknown-title">unsupported pane type: {type}</p>
        <p data-pane-ade-slot="unknown-hint">
          No loaded pane provides this type. Its layout entry is kept so it can be restored later.
        </p>
        {refused.map((pane) => (
          <p key={pane.id} data-pane-ade-slot="unknown-hint">
            {pane.id} did not load: {pane.errors[0] ?? "see the log"}
          </p>
        ))}
      </div>
    </div>
  );
}
