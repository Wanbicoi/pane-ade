import { errorMessage } from "@pane-ade/sdk";
import { HOST_MODULES } from "./host-modules.ts";

export type BundleResult = { ok: true; code: string } | { ok: false; error: string };

/** Bun's build failure carries per-file errors next to a summary message. */
function buildFailureDetail(error: unknown): string {
  if (typeof error !== "object" || error === null) return errorMessage(error);
  const messages: string[] = [];
  if ("errors" in error && Array.isArray(error.errors)) {
    for (const entry of error.errors) {
      if (typeof entry === "object" && entry !== null && "message" in entry) {
        if (typeof entry.message === "string") messages.push(entry.message);
      }
    }
  }
  const detail = messages.join("\n");
  return detail.length > 0 ? detail : errorMessage(error);
}

// @unit loader.bundle-client Bundle a pane's client entry for the browser
// Host modules stay as bare imports (see host-modules.ts); everything
// else the pane imports is bundled in, so a pane can bring its own npm
// dependencies. Build errors come back as text for the log. The bundle
// is built for production: Bun then compiles JSX to `react/jsx-runtime`, which
// every React build has. The development transform calls `jsxDEV`, which
// React's production build leaves undefined, so it failed in a built shell.
export async function bundleClient(entry: string): Promise<BundleResult> {
  try {
    const result = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      format: "esm",
      external: [...HOST_MODULES],
      sourcemap: "inline",
      minify: false,
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    });
    if (!result.success) {
      return { ok: false, error: result.logs.map((log) => log.message).join("\n") };
    }
    const output = result.outputs[0];
    if (!output) return { ok: false, error: "the build produced no output" };
    return { ok: true, code: await output.text() };
  } catch (error) {
    return { ok: false, error: buildFailureDetail(error) };
  }
}
