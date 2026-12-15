/*
 * Entry for `bun scripts/gen/css-hooks.ts`: prints every rendered scenario as JSON.
 * The portal shim has to load before anything imports `@pane-ade/ui`.
 */
await import("./portal.ts");
const { renderAll } = await import("./scenarios.tsx");
console.log(JSON.stringify(renderAll()));

export {};
