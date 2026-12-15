const { readdirSync } = require("node:fs");
const { join } = require("node:path");

/*
 * Boundary rules for the placement taxonomy in docs/placement.md:
 *
 *   packages/kernel/*    mechanisms and capabilities, no product nouns
 *   packages/sdk         the contract kernel exposes and panes consume
 *   packages/panes/*  one package per capability, shared/server/client ports
 *   packages/apps/*      runnable roots, and composition (the one place that names panes)
 */

const dirs = (relative) =>
  readdirSync(join(__dirname, "../..", relative), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

const paneNames = dirs("packages/panes");

/** Kernel packages that only run on the server. */
const KERNEL_SERVER = ["db", "layout", "workspace", "config", "agent", "loader"];

/**
 * Kernel packages a pane may reach without going through the SDK. Every
 * entry is a known gap, not a permission: remove it by moving the capability
 * behind the SDK. Format: [pane, kernel package, reason].
 */
const PANE_KERNEL_EXCEPTIONS = [];

/**
 * Pane-to-pane dependencies. A pane may import another only through that
 * pane's published contract, as `@pane-ade/contracts/<id>`, and only when listed
 * here. The matching `requires` is declared in the server manifest.
 */
const PANE_DEPENDENCIES = {
  explorer: ["git"],
  agents: ["git", "terminal"],
  tasks: ["terminal"],
  acp: ["terminal", "agents"],
};

const paneRules = paneNames.flatMap((name) => {
  const allowed = PANE_KERNEL_EXCEPTIONS.filter(([pane]) => pane === name).map(([, pkg]) => pkg);
  const forbiddenKernel = ["core", "protocol", ...KERNEL_SERVER].filter(
    (pkg) => !allowed.includes(pkg),
  );
  const contracts = [name, ...(PANE_DEPENDENCIES[name] ?? [])].join("|");
  return [
    {
      name: `pane-no-panes-${name}`,
      comment:
        "A pane never imports another pane's package; it reaches a dependency through @pane-ade/contracts.",
      severity: "error",
      from: { path: `^packages/panes/${name}/src/` },
      to: { path: "^packages/panes/", pathNot: `^packages/panes/${name}/` },
    },
    {
      name: `pane-contracts-declared-${name}`,
      comment:
        "A pane imports @pane-ade/contracts/<id> only for itself and the dependencies listed in PANE_DEPENDENCIES.",
      severity: "error",
      from: { path: `^packages/panes/${name}/src/` },
      to: { path: "^packages/contracts/", pathNot: `^packages/contracts/src/(${contracts})\\.ts$` },
    },
    {
      name: `pane-kernel-via-sdk-${name}`,
      comment:
        "A pane reaches the kernel through @pane-ade/sdk (and @pane-ade/ui for client ports), never a kernel package directly.",
      severity: "error",
      from: { path: `^packages/panes/${name}/src/` },
      to: { path: `^packages/kernel/(${forbiddenKernel.join("|")})/` },
    },
  ];
});

const kernelServiceRules = KERNEL_SERVER.filter((name) => name !== "db").map((name) => ({
  name: `kernel-service-isolated-${name}`,
  comment:
    "A kernel service depends on core, db, protocol, the SDK, and itself: never panes, apps, the browser host, or a sibling service.",
  severity: "error",
  from: { path: `^packages/kernel/${name}/` },
  to: {
    path: "^packages/",
    pathNot: `^packages/(kernel/(core|db|protocol|${name})|sdk)/`,
  },
}));

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "kernel-no-upward",
      comment: "The kernel and the SDK never import a pane or an app.",
      severity: "error",
      from: { path: "^packages/(kernel|sdk)/" },
      to: { path: "^packages/(panes|apps)/" },
    },
    {
      name: "core-no-imports",
      comment: "@pane-ade/core is the vocabulary; it imports no other package.",
      severity: "error",
      from: { path: "^packages/kernel/core/src/" },
      to: { path: "^packages/", pathNot: "^packages/kernel/core/" },
    },
    {
      name: "core-browser-safe",
      comment:
        "@pane-ade/core root is browser-safe: node/bun builtins live only in config.ts, logger.ts and local-host.ts.",
      severity: "error",
      from: {
        path: "^packages/kernel/core/src/",
        pathNot: "^packages/kernel/core/src/(config|logger|local-host)\\.ts$",
      },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "db-no-imports",
      comment: "@pane-ade/db is substrate; it imports no other package.",
      severity: "error",
      from: { path: "^packages/kernel/db/src/" },
      to: { path: "^packages/", pathNot: "^packages/kernel/db/" },
    },
    {
      name: "protocol-only-core",
      comment: "The wire contract may depend on core and itself only.",
      severity: "error",
      from: { path: "^packages/kernel/protocol/src/" },
      to: { path: "^packages/", pathNot: "^packages/kernel/(core|protocol)/" },
    },
    {
      name: "sdk-only-primitives",
      comment: "The pane contract depends on kernel core, the wire contract, and itself only.",
      severity: "error",
      from: { path: "^packages/sdk/src/" },
      to: { path: "^packages/", pathNot: "^packages/(kernel/(core|protocol)|sdk)/" },
    },
    ...kernelServiceRules,
    {
      name: "ui-no-server",
      comment:
        "The browser host never imports server kernel packages, panes, or the server half of composition.",
      severity: "error",
      from: { path: "^packages/kernel/ui/" },
      to: {
        path: `^packages/(panes|apps/server|apps/cli|kernel/(${KERNEL_SERVER.join("|")})|sdk/src/server)/`,
      },
    },
    {
      name: "shell-client-kernel-only",
      comment:
        "The shell chrome is browser code over kernel state: it depends on core, protocol, the SDK, the browser host and the search wire types, never panes, apps or server packages.",
      severity: "error",
      from: { path: "^packages/kernel/shell/" },
      to: {
        path: "^packages/",
        pathNot: "^packages/(kernel/(core|protocol|ui|search|shell)|sdk)/",
      },
    },
    {
      name: "pane-no-upward",
      comment: "Panes do not import apps or the composition root.",
      severity: "error",
      from: { path: "^packages/panes/" },
      to: { path: "^packages/apps/" },
    },
    ...paneRules,
    {
      name: "pane-no-ui-host",
      comment:
        "A pane imports @pane-ade/ui, the SDK's client runtime. @pane-ade/ui/host is the shell's half (runtime creation, dock state, notification stack) and is not part of the pane contract.",
      severity: "error",
      from: { path: "^packages/panes/" },
      to: { path: "^packages/kernel/ui/src/host\\.ts$" },
    },
    {
      name: "contracts-only-contract-entry",
      comment:
        "@pane-ade/contracts re-exports each provider's src/shared/contract folder and nothing else.",
      severity: "error",
      from: { path: "^packages/contracts/" },
      to: {
        path: "^packages/",
        pathNot: "^packages/(contracts|panes/[^/]+/src/shared/contract)/",
      },
    },
    {
      name: "contract-pure",
      comment:
        "A contract folder is copied verbatim for user panes: it imports only its own files, the SDK shared entry, a dependency's published contract (@pane-ade/contracts/<id>), and packages like zod.",
      severity: "error",
      from: { path: "^packages/panes/([^/]+)/src/shared/contract/" },
      to: {
        path: "^packages/",
        pathNot: [
          "^packages/panes/$1/src/shared/contract/",
          "^packages/sdk/src/shared/",
          "^packages/contracts/src/",
        ],
      },
    },
    {
      name: "server-port-no-client",
      comment: "A server port never reaches a client port, the shell, or the browser contract.",
      severity: "error",
      from: { path: "^packages/panes/[^/]+/src/server/" },
      to: {
        path: "^packages/(panes/[^/]+/src/client|apps/client|kernel/ui|sdk/src/client)/",
      },
    },
    {
      name: "client-port-no-server",
      comment:
        "A client port never reaches a server port, the server app, the database, or the server contract.",
      severity: "error",
      from: { path: "^packages/panes/[^/]+/src/client/" },
      to: {
        path: "^packages/(panes/[^/]+/src/server|apps/server|apps/cli|kernel/db|sdk/src/server)/",
      },
    },
    {
      name: "shared-port-pure",
      comment:
        "Shared code is contract only: no client, server, apps, kernel services, or the browser host.",
      severity: "error",
      from: { path: "^packages/panes/[^/]+/src/shared/" },
      to: {
        path: `^packages/(panes/[^/]+/src/(client|server)|apps|kernel/(${KERNEL_SERVER.join("|")}|ui)|sdk/src/(client|server))/`,
      },
    },
    {
      name: "sdk-server-no-client",
      comment: "The SDK server half never reaches the client contract.",
      severity: "error",
      from: { path: "^packages/sdk/src/server/" },
      to: { path: "^packages/sdk/src/client/" },
    },
    {
      name: "sdk-client-no-server",
      comment: "The SDK client half never reaches the server contract.",
      severity: "error",
      from: { path: "^packages/sdk/src/client/" },
      to: { path: "^packages/sdk/src/server/" },
    },
    {
      name: "sdk-shared-pure",
      comment: "The SDK shared contract imports neither port.",
      severity: "error",
      from: { path: "^packages/sdk/src/shared/" },
      to: { path: "^packages/sdk/src/(client|server)/" },
    },
    {
      name: "server-no-ui",
      comment: "The server never imports the browser host or the browser contract.",
      severity: "error",
      from: { path: "^packages/apps/server/" },
      to: { path: "^packages/(kernel/ui|sdk/src/client)/" },
    },
    {
      name: "browser-no-server",
      comment: "Browser code talks to the server over the protocol, not through implementation.",
      severity: "error",
      from: { path: "^packages/(kernel/ui|apps/client)/" },
      to: {
        path: `^packages/(apps/server|apps/cli|kernel/(${KERNEL_SERVER.join("|")})|sdk/src/server)/`,
      },
    },
    {
      name: "composition-no-runnable-apps",
      comment: "The composition root wires packages but never imports a runnable app.",
      severity: "error",
      from: { path: "^packages/apps/composition/" },
      to: { path: "^packages/apps/(server|client|cli)/" },
    },
    {
      name: "no-unresolved",
      comment:
        "Every import must resolve; an undeclared workspace package is also a boundary violation. `pane-ade:*` modules are made up by the binary's build.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true, pathNot: "^pane-ade:" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: "(\\.test\\.ts$|\\.spec\\.ts$|/dist/|/node_modules/)",
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
      extensions: [".ts", ".tsx", ".js", ".jsx"],
    },
  },
};
