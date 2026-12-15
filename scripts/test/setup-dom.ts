/*
 * NOTE: Bun preload for the component tests. `bunfig.toml` runs it before every test
 * file, so `@testing-library/react` and `userEvent` find a real document.
 *
 * happy-dom also installs its own `fetch`, `Request`, `Response`, `Headers` and
 * `WebSocket`. Server and loader tests drive Bun's networking against local
 * servers, so the preload restores the runtime's implementations after the DOM
 * is registered.
 *
 * It also raises the default test timeout: real git, ssh and child-process tests outrun
 * Bun's 5 s on a busy machine (`bunfig.toml` has no key for it).
 */

import { setDefaultTimeout } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

setDefaultTimeout(30_000);

const runtimeGlobals = [
  "fetch",
  "Request",
  "Response",
  "Headers",
  "FormData",
  "Blob",
  "WebSocket",
] as const;

const bunGlobals = new Map<string, PropertyDescriptor | undefined>(
  runtimeGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);

GlobalRegistrator.register({
  url: "http://localhost/",
  // NOTE: Component tests assert on the frame element; loading its remote page is noise.
  settings: { disableIframePageLoading: true },
});

for (const [name, descriptor] of bunGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
}
