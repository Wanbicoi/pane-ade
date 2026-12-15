import type { DockSurface } from "@pane-ade/core";
import { useMemo } from "react";
import { dockSides } from "./surfaces.ts";
import { useClientState } from "./use-client.ts";

/** The dock's surfaces in priority order, the same array while the surfaces are. */
export function useDockSides(): DockSurface[] {
  const surfaces = useClientState((state) => state.surfaces);
  return useMemo(() => dockSides({ surfaces }), [surfaces]);
}
