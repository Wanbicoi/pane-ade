import { useClientState } from "@pane-ade/ui";
import { useEffect } from "react";

const DARK_QUERY = "(prefers-color-scheme: dark)";

// @unit client.follow-system-color-scheme Report the browser's color scheme preference to the store
// `ui.colorScheme: "system"` shows whichever scheme the browser prefers, live.
// The store resolves the scheme and bumps the stylesheet revision when it changes.
export function useSystemColorScheme(): void {
  const setSystemDark = useClientState((s) => s.setSystemDark);
  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const report = () => setSystemDark(query.matches);
    report();
    query.addEventListener("change", report);
    return () => query.removeEventListener("change", report);
  }, [setSystemDark]);
}
