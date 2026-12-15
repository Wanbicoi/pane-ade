import { type LinksConfig, linksConfigSchema, parseWithSchema } from "@pane-ade/core";
import { useMemo, useSyncExternalStore } from "react";
import { clientState, subscribeClient } from "../active.ts";

type Pattern = LinksConfig["patterns"][number];

const NONE: readonly Pattern[] = [];

function never(): () => void {
  return () => {};
}

/**
 * The configured link patterns, re-read when the config changes so a reload re-scans the
 * text. With `enabled` false it neither reads nor subscribes, so a view that shows no
 * links also needs no running client.
 */
export function useLinkPatterns(enabled: boolean): readonly Pattern[] {
  const read = (): unknown => (enabled ? clientState().config?.sections.links : undefined);
  // The same read serves the static render that builds the css hooks.
  const section = useSyncExternalStore(
    enabled ? (listener) => subscribeClient(listener) : never,
    read,
    read,
  );
  return useMemo(
    () => (enabled ? (parseWithSchema(linksConfigSchema, section)?.patterns ?? NONE) : NONE),
    [enabled, section],
  );
}
