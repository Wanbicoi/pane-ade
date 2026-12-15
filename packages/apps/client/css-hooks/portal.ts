import { mock } from "bun:test";
import { dirname, join } from "node:path";
import { createElement, type ReactNode } from "react";

/*
 * NOTE: Base UI mounts menu popups through a portal, which server rendering skips,
 * so no `menu-*` slot would ever reach the docs. This swaps the portal for a
 * plain provider; the popup then renders in place. Import it before `@pane-ade/ui`.
 */
const menu = Bun.resolveSync(
  "@base-ui/react/menu",
  join(import.meta.dir, "../../../kernel/ui/src"),
);
const real = await import(menu);
const { MenuPortalContext } = await import(join(dirname(menu), "portal/MenuPortalContext.mjs"));

function InlinePortal({ children }: { children: ReactNode }) {
  return createElement(MenuPortalContext.Provider, { value: true }, children);
}

mock.module(menu, () => ({ ...real, Menu: { ...real.Menu, Portal: InlinePortal } }));
