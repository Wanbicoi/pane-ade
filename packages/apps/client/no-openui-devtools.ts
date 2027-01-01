/**
 * @public Stands in for `@openuidev/devtools` (see `vite.config.ts`). OpenUI's renderer
 * mounts its inspector, a floating button, in a development build; the alias makes that
 * mount draw nothing, so the button never covers the bar.
 */
export function OpenUIDevtools(): null {
  return null;
}
