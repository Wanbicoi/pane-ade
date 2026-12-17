import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PaneAdeError } from "@pane-ade/core";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import { panesDir } from "./discover.ts";

function pascal(id: string): string {
  return id
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

interface Names {
  id: string;
  slot: string | null;
  paneType: string;
  newCommand: string;
  openCommand: string;
}

// The scaffold's naming convention: `pane.new<Type>` opens another pane, `<type>.open` reveals
// one. Built-in panes write their own ids; only a scaffolded pane follows the pattern.
function names(id: string, slot: string | null): Names {
  const paneType = slot ?? id;
  return {
    id,
    slot,
    paneType,
    newCommand: `pane.new${pascal(paneType)}`,
    openCommand: `${paneType}.open`,
  };
}

function templates(n: Names): Record<string, string> {
  const packageJson = {
    name: `pane-ade-pane-${n.id}`,
    version: "0.1.0",
    private: true,
    type: "module",
    "pane-ade": {
      id: n.id,
      ...(n.slot ? { slot: n.slot } : {}),
      contract: `${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`,
      css: `./${n.id}.css`,
    },
    devDependencies: {
      "@types/bun": "^1.4.4",
      "@types/react": "^19.2.0",
      react: "^19.2.0",
    },
  };
  const tsconfig = {
    compilerOptions: {
      target: "ESNext",
      module: "ESNext",
      moduleResolution: "bundler",
      jsx: "react-jsx",
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      lib: ["ESNext", "DOM", "DOM.Iterable"],
      types: ["bun"],
      // NOTE: @pane-ade/ui is host source that tsc compiles beside yours. Without this it resolves its
      // own copy of React's types and the two collide; pin both to the one you installed.
      paths: {
        react: ["./node_modules/@types/react"],
        "react/*": ["./node_modules/@types/react/*"],
      },
    },
    include: ["src"],
  };
  return {
    "package.json": `${JSON.stringify(packageJson, null, 2)}\n`,
    "tsconfig.json": `${JSON.stringify(tsconfig, null, 2)}\n`,
    [`${n.id}.css`]: `/* The ${n.id} pane's theme: style the data-pane-ade-slot hooks the pane renders. */\n`,
    "src/shared/index.ts": `import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/*
 * The shared manifest: what this pane adds, readable by both sides.
 * Keep it pure (no browser, no node:*): the server loads it in-process.
 */
export const manifest = {
  id: ${JSON.stringify(n.id)},
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    ${JSON.stringify(n.paneType)}: emptyPaneDefinition(${JSON.stringify(n.paneType)}, { singleton: true }),
  },
  commands: [
    { id: ${JSON.stringify(n.newCommand)}, title: "New ${n.paneType} pane", group: "pane" },
    { id: ${JSON.stringify(n.openCommand)}, title: "Open ${n.paneType}", group: ${JSON.stringify(n.paneType)} },
  ],
} as const satisfies PaneManifest;
`,
    "src/shared/methods.ts": `import { z } from "@pane-ade/sdk/server";

/*
 * One schema per server method. pane-ade checks every call against this map before it
 * reaches the server process, and the client imports \`typeof methods\` (type only) so
 * paneClient knows each method's params and result.
 */
export const methods = {
  hello: { result: z.object({ pane: z.string(), workspaces: z.array(z.string()) }) },
};
`,
    "src/server/index.ts": `import { defineServerPane } from "@pane-ade/sdk/server";

/*
 * Server code runs in its own process; pane-ade restarts it if it crashes.
 * Methods take JSON and return JSON, and are declared in ../shared/methods.ts. For a method with
 * params, wrap the handler: method(methods.<name>.params, async (params, ctx) => ...).
 * Use ctx.log(...) or console.error for output; stdout belongs to the protocol.
 */
export default defineServerPane({
  methods: {
    hello: async (_params, ctx) => {
      const workspaces = await ctx.workspaces.list();
      return { pane: ctx.id, workspaces: workspaces.map((workspace) => workspace.name) };
    },
  },
});
`,
    "src/client/index.tsx": `import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { paneClient, workbench } from "@pane-ade/ui";
import { useEffect, useState } from "react";
import { manifest } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";

// Typed by the schemas in ../shared/methods.ts: a wrong method name or params fails \`tsc\`.
const api = paneClient<typeof methods>(${JSON.stringify(n.id)});

function View() {
  const [reply, setReply] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.call("hello").then(setReply, (e: Error) => setError(e.message));
  }, []);
  return (
    <div data-pane-ade-slot="${n.id}-pane">
      <p>${n.id} is running.</p>
      {error ? <pre>{error}</pre> : <pre>{JSON.stringify(reply, null, 2)}</pre>}
    </div>
  );
}

const view: PaneView = { icon: "square", title: () => ${JSON.stringify(n.paneType)}, View };

const target = { kind: "pane", type: ${JSON.stringify(n.paneType)} } as const;

// The pane is a singleton (see the shared manifest), so opening it again reveals it.
const openPane = () => void workbench.open({ target });
const newPane = () => void workbench.open({ target, duplicate: true });

const client: ClientManifest = {
  ...manifest,
  views: { ${JSON.stringify(n.paneType)}: view },
  commandHandlers: {
    ${JSON.stringify(n.newCommand)}: newPane,
    ${JSON.stringify(n.openCommand)}: openPane,
  },
};

export default client;
`,
  };
}

interface ScaffoldResult {
  dir: string;
  files: string[];
}

// @unit loader.scaffold-pane Create a working pane folder in the config directory
// Writes shared, server and client entries that load, render a pane,
// and call their own server, so an agent starts from something that runs.
// A slot pane takes the built-in's pane type and command names.
export function scaffoldPane(options: {
  configDir: string;
  id: string;
  slot?: string;
}): ScaffoldResult {
  if (!/^[a-z][a-z0-9-]*$/.test(options.id)) {
    throw new PaneAdeError(
      "id must be lowercase letters, digits and dashes, starting with a letter",
    );
  }
  const dir = join(panesDir(options.configDir), options.id);
  if (existsSync(dir)) throw new PaneAdeError(`${dir} already exists`);
  const files = templates(names(options.id, options.slot ?? null));
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }
  return { dir, files: Object.keys(files) };
}
