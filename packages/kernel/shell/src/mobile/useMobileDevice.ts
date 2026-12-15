import { useClient, useClientState } from "@pane-ade/ui";
import { loadMobileDevice, startMobileDeviceWriter } from "@pane-ade/ui/host";
import { useEffect } from "react";

/**
 * A phone-sized viewport on a touch-only device. A narrow desktop window has a
 * fine pointer, so it stays desktop however small it is made.
 */
const NARROW_QUERY = "(max-width: 767px) and (any-pointer: coarse) and (not (any-pointer: fine))";

// @unit client.use-mobile-device Keep this device's mobile settings stored and follow the touch viewport
// The settings (the layout the user pinned, the workspace the phone looks at)
// are read from storage once and written back as they change; whether this
// is a touch-only, phone-sized viewport is reported as it changes, live, so
// rotating or resizing a phone switches the shell, while a narrow window on a
// mouse desktop does not. The store derives the shell mode from the two, so
// neither can overwrite the other. The views themselves are the server's.
export function useMobileDevice(): void {
  const store = useClient().client.store;
  const setViewportNarrow = useClientState((s) => s.setViewportNarrow);

  useEffect(() => {
    // @call ui.load-mobile-device Read the stored settings
    store.getState().setMobileDevice(loadMobileDevice());
    // @call ui.start-mobile-device-writer Store them as they change
    return startMobileDeviceWriter(store);
  }, [store]);

  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const report = () => setViewportNarrow(query.matches);
    report();
    query.addEventListener("change", report);
    return () => query.removeEventListener("change", report);
  }, [setViewportNarrow]);
}
