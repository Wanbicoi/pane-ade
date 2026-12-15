import { useEffect, useState } from "react";
import { usePaneView } from "./view.ts";

const FLASH_MS = 1500;

function remainingOf(restoredAt: number | undefined): number {
  if (restoredAt === undefined) return 0;
  return Math.min(FLASH_MS, Math.max(0, FLASH_MS - (Date.now() - restoredAt)));
}

// @unit ui.use-restore-flash Say whether a pane was just restored, so it can mark where it landed
// A restore stamps the pane's view with `restoredAt`. The pane marks its target for a
// moment and the mark clears itself. A stamp that is already old (a reload, a client
// that joined later) marks nothing, and the wait never exceeds the flash. The mark is derived
// while rendering, so it is there from the first frame; the only state is the stamp whose
// time ran out, which the timer sets.
export function useRestoreFlash(paneId: string): boolean {
  const restoredAt = usePaneView(paneId)?.restoredAt;
  const [expired, setExpired] = useState<number | undefined>(undefined);

  useEffect(() => {
    const remaining = remainingOf(restoredAt);
    if (restoredAt === undefined || remaining <= 0) return undefined;
    const timer = setTimeout(() => setExpired(restoredAt), remaining);
    return () => clearTimeout(timer);
  }, [restoredAt]);

  return remainingOf(restoredAt) > 0 && expired !== restoredAt;
}
