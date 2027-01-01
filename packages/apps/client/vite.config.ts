import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";

const COMPRESSIBLE = /\.(html|js|css|json|svg|txt)$/;

/*
 * Writes a gzip copy beside each text file of the build, so the server sends the
 * compressed bytes it already has instead of compressing a 2 MB bundle per request.
 */
function precompressBuild(): Plugin {
  let outDir = "";
  return {
    name: "pane-ade-precompress",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const files = await readdir(outDir, { recursive: true });
      await Promise.all(
        files
          .filter((name) => COMPRESSIBLE.test(name))
          .map(async (name) => {
            const path = join(outDir, name);
            const gzipped = gzipSync(await readFile(path), { level: 9 });
            await writeFile(`${path}.gz`, gzipped);
          }),
      );
    },
  };
}

const apiPort = process.env.PANE_ADE_PORT ?? "4780";
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const uiPort = Number(process.env.PANE_ADE_UI_PORT ?? "5173");
// Unset keeps Vite's loopback default; `0.0.0.0` opens the dev UI to the local network.
const uiHost = process.env.PANE_ADE_UI_HOST;

/*
 * NOTE: The browser sends requests from the Vite origin, but the API only accepts
 * its own origin (CSRF guard). Rewrite it on the way through, like the WS
 * proxy already does for upgrades.
 */
const apiProxy: ProxyOptions = {
  target: apiOrigin,
  configure: (proxy) => {
    proxy.on("proxyReq", (request) => {
      request.setHeader("origin", apiOrigin);
    });
  },
};

export default defineConfig({
  plugins: [react(), precompressBuild()],
  resolve: {
    alias: {
      "@openuidev/devtools": resolve(import.meta.dirname, "no-openui-devtools.ts"),
    },
  },
  build: {
    rollupOptions: {
      /*
       * NOTE: zod 4 ships `@__PURE__` annotations Rollup cannot place. Rollup drops
       * them and the bundle stays correct, so hide that one warning for
       * dependencies only; our own code still reports it.
       */
      onwarn(warning, warn) {
        if (warning.code === "INVALID_ANNOTATION" && warning.id?.includes("node_modules/zod/")) {
          return;
        }
        warn(warning);
      },
    },
  },
  server: {
    host: uiHost,
    port: uiPort,
    strictPort: true,
    proxy: {
      "/api": apiProxy,
      "/trpc": apiProxy,
      "/ws": {
        target: `ws://127.0.0.1:${apiPort}`,
        ws: true,
        configure: (proxy) => {
          proxy.on("proxyReqWs", (request) => {
            request.setHeader("origin", apiOrigin);
          });
        },
      },
    },
  },
});
