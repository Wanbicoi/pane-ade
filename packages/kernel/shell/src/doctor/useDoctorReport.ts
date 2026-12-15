import { type DoctorReport, trpcQuery } from "@pane-ade/ui";
import { useCallback, useEffect, useReducer, useRef } from "react";

export type DoctorState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; report: DoctorReport };

interface Loaded {
  state: DoctorState;
  /** True while a report is being read, which a refresh does with the last report still shown. */
  busy: boolean;
}

type Action =
  | { type: "load" }
  | { type: "ready"; report: DoctorReport }
  | { type: "failed"; message: string };

// NOTE: One reducer so `state` and `busy` always move together.
function reduce(loaded: Loaded, action: Action): Loaded {
  switch (action.type) {
    case "load":
      return { ...loaded, busy: true };
    case "ready":
      return { state: { status: "ready", report: action.report }, busy: false };
    case "failed":
      return { state: { status: "error", message: action.message }, busy: false };
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}

// @unit client.doctor-use-report Load the doctor report, and again on request
// The report is read when asked, so a config edit or a pane reload shows on the next
// look. A refresh keeps the last report on screen until the new one arrives, a newer
// read cancels an older one, and a response that lands after the pane closed is dropped.
export function useDoctorReport(): { state: DoctorState; busy: boolean; refresh: () => void } {
  const [loaded, dispatch] = useReducer(reduce, { state: { status: "loading" }, busy: true });
  const current = useRef<AbortController | null>(null);

  // NOTE: Stable identity, because the effect below must run once, not on every render.
  const load = useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    dispatch({ type: "load" });
    // @call server.read-doctor-facts Read the report from the running server
    trpcQuery("doctor.report", undefined, { signal: controller.signal })
      .then((report) => {
        if (!controller.signal.aborted) dispatch({ type: "ready", report });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        dispatch({
          type: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      });
  }, []);

  useEffect(() => {
    load();
    return () => current.current?.abort();
  }, [load]);

  return { state: loaded.state, busy: loaded.busy, refresh: load };
}
