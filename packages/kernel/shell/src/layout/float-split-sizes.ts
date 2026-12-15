import type { FloatSurface } from "@pane-ade/core";
import { useEffect, useRef } from "react";

// The key react-resizable-panels saves a split's sizes under: its prefix, then the `autoSaveId`
// LayoutView gives the split (`pane-ade-<path>`). A float's splits have paths `float-<id>` and
// `float-<id>-<position or tab>`, so one prefix names them all.
const SIZES_KEY_PREFIX = "react-resizable-panels:pane-ade-float-";

// @unit client.forget-float-split-sizes Delete the saved split sizes of one floating window
// A float id is never reused, so its entries would stay in storage for good.
function forgetFloatSplitSizes(storage: Storage, floatId: string): void {
  const own = `${SIZES_KEY_PREFIX}${floatId}`;
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const key of keys) {
    if (key !== null && (key === own || key.startsWith(`${own}-`))) storage.removeItem(key);
  }
}

// @unit client.use-forget-removed-floats Forget the split sizes of every float that left the store
// Reacts to the surfaces the client holds, so a window closed here or elsewhere, or gone from a
// reconnect's snapshot, is cleaned alike.
export function useForgetRemovedFloats(floats: readonly FloatSurface[]): void {
  const known = useRef(new Set<string>());
  useEffect(() => {
    const present = new Set(floats.map((float) => float.id));
    for (const id of known.current) {
      // @call client.forget-float-split-sizes Delete the entries of the window that is gone
      if (!present.has(id)) forgetFloatSplitSizes(localStorage, id);
    }
    known.current = present;
  }, [floats]);
}
