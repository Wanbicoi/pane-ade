import { type ClientStore, stateConfig, stateSnapshot } from "@pane-ade/ui/host";
import { z } from "zod";
import { type CustomCssState, customCssHref } from "./custom-css.ts";

const STORAGE_KEY = "pane-ade.boot-cache.v1";
const STYLE_ID = "pane-ade-custom-css-cache";
const WRITE_DELAY_MS = 400;

const bootCacheSchema = z.object({
  config: stateConfig,
  snapshot: stateSnapshot,
  css: z.string().nullable(),
});

type BootCache = z.infer<typeof bootCacheSchema>;

// NOTE: A dev server on a throwaway database never knows the cached ids, so
// `bun run dev` (which passes `--temp-db`) sets this and every load starts from the server.
const DISABLED = import.meta.env.VITE_PANE_ADE_NO_BOOT_CACHE === "1";

function read(): BootCache | null {
  if (DISABLED) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed = bootCacheSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

let restored = false;
let restoredWorkspaceIds: string[] = [];

// @unit client.restored-from-cache Report whether this load started from the cached shell
export function restoredFromCache(): boolean {
  return restored;
}

// @unit client.boot-cache Repaint the last known shell before the server answers
// Keeps the last config, state snapshot and custom stylesheet in
// localStorage. A reload seeds the store and an inline style from them, so
// the loading screen only shows on the very first visit; live pushes then
// replace the cached values. A bad or oversized cache is ignored.
export function restoreBootCache(store: ClientStore): void {
  const cache = read();
  if (!cache) return;
  restored = true;
  restoredWorkspaceIds = cache.snapshot.workspaces.map((w) => w.id);
  if (cache.css !== null) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = cache.css;
    document.head.appendChild(style);
  }
  const state = store.getState();
  state.applyConfig(cache.config);
  state.applySnapshot(cache.snapshot);
  // NOTE: The inline style stands in for the stylesheet, so the shell need not wait for the link.
  state.markCustomCssSettled(state.customCssRev);
}

// @unit client.discard-foreign-cache Reload when the cached shell came from another server
// The cache lives in the origin's localStorage, so a different database
// served on the same port leaves ids this server has never heard of. Panes
// mounted from them would fail against unknown workspaces; drop the cache
// and reload from the live snapshot instead.
export function discardForeignCache(live: { workspaces: { id: string }[] }): boolean {
  if (!restored) return false;
  const known = new Set(live.workspaces.map((w) => w.id));
  if (restoredWorkspaceIds.every((id) => known.has(id))) {
    restoredWorkspaceIds = [];
    return false;
  }
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  window.location.reload();
  return true;
}

// @unit client.drop-cached-css-style Remove the inline stylesheet stand-in
export function dropCachedCssStyle(): void {
  document.getElementById(STYLE_ID)?.remove();
}

let cachedCss: string | null | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function persist(store: ClientStore): void {
  const {
    config,
    customCss,
    rev,
    workspaces,
    activeWorkspaceId,
    panes,
    surfaces,
    layoutError,
    surfacePanes,
    mobileViews,
  } = store.getState();
  if (config === null || cachedCss === undefined) return;
  const cache: BootCache = {
    config: { keymap: config.keymap, sections: config.sections, customCss },
    snapshot: {
      rev,
      workspaces,
      activeWorkspaceId,
      panes: [...panes, ...surfacePanes],
      surfaces,
      ...(layoutError ? { layoutError } : {}),
      mobile: mobileViews,
    },
    css: customCss ? cachedCss : null,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // NOTE: Quota or private mode: the next load just shows the loading screen.
  }
}

function schedulePersist(store: ClientStore): void {
  clearTimeout(timer);
  timer = setTimeout(() => persist(store), WRITE_DELAY_MS);
}

// @unit client.remember-custom-css Cache the stylesheet text the live link loaded
export async function rememberCustomCss(
  { present, rev, scheme, theme }: CustomCssState,
  store: ClientStore,
): Promise<void> {
  // NOTE: A preview lasts until reload, so the next boot must not paint it.
  if (theme !== null) return;
  try {
    if (!present) {
      cachedCss = null;
    } else {
      const response = await fetch(customCssHref(rev, scheme, null));
      if (!response.ok) return;
      cachedCss = await response.text();
    }
    schedulePersist(store);
  } catch {
    // Offline: keep whatever was cached.
  }
}

// @unit client.start-boot-cache-writer Persist the boot cache whenever the store changes
export function startBootCacheWriter(store: ClientStore): () => void {
  cachedCss ??= document.getElementById(STYLE_ID)?.textContent ?? undefined;
  const off = store.subscribe(() => schedulePersist(store));
  return () => {
    off();
    clearTimeout(timer);
  };
}
