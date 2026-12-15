import { join } from "node:path";

const NOT_BUILT_PAGE = `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>pane-ade</title>
  <style>body{background:#0b0d10;color:#d8dee9;font:14px/1.6 ui-monospace,monospace;display:grid;place-items:center;height:100vh;margin:0}</style>
  </head>
  <body>
    <div>
      <h1>pane-ade</h1>
      <p>The UI bundle is not built yet. Run:</p>
      <pre>bun run build</pre>
      <p>then reload this page. The API is live at <code>/api/health</code>.</p>
    </div>
  </body>
</html>`;

type StaticHandler = (pathname: string, acceptEncoding?: string) => Promise<Response>;

/** The built files of a compiled program, by URL path (`/index.html`, `/assets/x.js.gz`), each a path `Bun.file` reads. */
export type EmbeddedFiles = Readonly<Record<string, string>>;

// Where a built file is read from, by URL path.
type Locate = (name: string) => Bun.BunFile | undefined;

// Vite names every file under `assets/` with a content hash, so a new build
// never reuses a URL and those files can be cached for a year.
const HASHED_CACHE = "public, max-age=31536000, immutable";
// `index.html` names the hashed files of one build, so the browser must ask for it again.
const REVALIDATE = "no-cache";

// True when the client accepts gzip; `gzip;q=0` refuses it.
function acceptsGzip(header: string | undefined): boolean {
  if (header === undefined || header === "") return false;
  return header.split(",").some((part) => {
    const [coding, ...params] = part.trim().split(";");
    if (coding?.trim().toLowerCase() !== "gzip") return false;
    return !params.some((param) => /^q\s*=\s*0(\.0*)?$/.test(param.trim()));
  });
}

// Serves one built file, its `.gz` copy when the client takes gzip (written at build time).
async function serveFile(
  locate: Locate,
  path: string,
  options: { cacheControl: string; contentType?: string },
  acceptEncoding: string | undefined,
): Promise<Response | undefined> {
  const file = locate(path);
  if (file === undefined || !(await file.exists())) return undefined;
  const headers = {
    "cache-control": options.cacheControl,
    "content-type": options.contentType ?? file.type,
    vary: "Accept-Encoding",
  };
  if (acceptsGzip(acceptEncoding)) {
    const compressed = locate(`${path}.gz`);
    if (compressed !== undefined && (await compressed.exists())) {
      return new Response(compressed, { headers: { ...headers, "content-encoding": "gzip" } });
    }
  }
  return new Response(file, { headers });
}

// @unit server.static-handler Serve the built UI bundle
// Serves `packages/apps/client/dist`, or the files a compiled program embeds, with an SPA
// fallback to `index.html`. A missing build returns a small page that asks for `bun run build`.
export function createStaticHandler(
  source: string | EmbeddedFiles = join(import.meta.dir, "../../client/dist"),
): StaticHandler {
  const locate: Locate =
    typeof source === "string"
      ? (name) => Bun.file(join(source, name))
      : (name) => {
          const file = source[name];
          return file === undefined ? undefined : Bun.file(file);
        };

  return async function serveStatic(pathname: string, acceptEncoding?: string): Promise<Response> {
    if (pathname === "/" || !pathname.includes(".")) {
      const shell = await serveFile(
        locate,
        "/index.html",
        { cacheControl: REVALIDATE, contentType: "text/html; charset=utf-8" },
        acceptEncoding,
      );
      if (shell !== undefined) return shell;
      return new Response(NOT_BUILT_PAGE, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    const cacheControl = pathname.startsWith("/assets/") ? HASHED_CACHE : REVALIDATE;
    const asset = await serveFile(locate, pathname, { cacheControl }, acceptEncoding);
    if (asset !== undefined) return asset;
    return new Response("not found", { status: 404 });
  };
}
