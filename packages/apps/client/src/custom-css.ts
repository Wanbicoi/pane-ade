import type { ColorScheme } from "@pane-ade/core";

const LINK_ID = "pane-ade-custom-css";

export interface CustomCssState {
  present: boolean;
  rev: number;
  scheme: ColorScheme;
  theme: string | null;
}

// @unit client.custom-css-href Build the cache-busting custom CSS URL
export function customCssHref(rev: number, scheme: ColorScheme, theme: string | null): string {
  const named = theme === null ? "" : `&theme=${encodeURIComponent(theme)}`;
  return `/api/custom-css?scheme=${scheme}${named}&v=${rev}`;
}

// @unit client.custom-css Load and live-reload the custom CSS file
// Injects a stylesheet link and bumps its cache-busting query on
// reload. Calls back once the stylesheet has settled (loaded, failed, or
// been removed) so the shell and dependent views can re-read its styles.
// Missing CSS removes the link (headless fallback).
export function applyCustomCss(
  { present, rev, scheme, theme }: CustomCssState,
  onSettled: () => void,
): () => void {
  const found = document.getElementById(LINK_ID);
  const existing = found instanceof HTMLLinkElement ? found : null;
  if (!present) {
    existing?.remove();
    onSettled();
    return () => {};
  }
  const href = customCssHref(rev, scheme, theme);
  const link = existing ?? document.createElement("link");
  if (!existing) {
    link.id = LINK_ID;
    link.rel = "stylesheet";
  }
  if (link.getAttribute("href") === href && link.sheet) {
    onSettled();
    return () => {};
  }
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    onSettled();
  };
  link.addEventListener("load", settle);
  link.addEventListener("error", settle);
  if (link.getAttribute("href") !== href) link.setAttribute("href", href);
  if (!link.isConnected) document.head.appendChild(link);
  return () => {
    link.removeEventListener("load", settle);
    link.removeEventListener("error", settle);
  };
}
