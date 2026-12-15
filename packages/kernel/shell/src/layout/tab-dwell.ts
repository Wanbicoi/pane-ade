const TAB_DWELL_MS = 600;

interface TabDwell {
  point: (key: string | null) => void;
  clear: () => void;
}

// @unit client.tab-dwell Open a tab after the drag pointer rests on it
// The browser-like "hover to open": the timer restarts whenever the tab under the pointer changes,
// fires once per rest, and clears when the pointer leaves every tab.
export function createTabDwell(open: (key: string) => void, delay = TAB_DWELL_MS): TabDwell {
  let current: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = (): void => {
    clearTimeout(timer);
    timer = undefined;
    current = null;
  };
  return {
    clear,
    point: (key) => {
      if (key === current) return;
      clearTimeout(timer);
      current = key;
      if (key === null) return;
      timer = setTimeout(() => open(key), delay);
    },
  };
}
