import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { errorMessage, VERSION } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";

const log = createLogger("host");

/** The file `bun run build:host` writes for a platform, and the release carries under the same name. */
export function helperFileName(platform: string): string {
  return `pane-ade-host-${platform}${platform.startsWith("windows-") ? ".exe" : ""}`;
}

const RELEASES = "https://github.com/Wanbicoi/pane-ade/releases/download";
const SUMS_FILE = "HELPER-SHA256SUMS";
const ID_FILE = "helper-id";
const PRIVATE = 0o700;
/** The sums file and the id are a few hundred bytes; a helper is about 120 MB. */
const MAX_TEXT_BYTES = 64 * 1024;
const MAX_HELPER_BYTES = 256 * 1024 * 1024;
const TEXT_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

interface HelperDownload {
  /** The release tag's version: the helpers of a release are the ones its server sends. */
  readonly version: string;
  /** Where the release's files are kept; a private folder per version. */
  readonly dir: string;
  readonly baseUrl: string;
  readonly fetch: (url: string, signal: AbortSignal) => Promise<Response>;
}

/** What one release file is fetched with: its name, where it lands, how much of it is accepted and for how long. */
interface Fetched {
  readonly name: string;
  readonly path: string;
  readonly limit: number;
  readonly timeoutMs: number;
}

const defaults = (): HelperDownload => ({
  version: VERSION,
  dir: join(homedir(), ".local", "state", "pane-ade", "host", VERSION),
  baseUrl: `${RELEASES}/v${VERSION}`,
  fetch: (url, signal) => fetch(url, { signal }),
});

// rules: TS-17 exception — null is `HelperBuild`'s contract for "no helper for this platform", which this build is passed as; remove when that contract says undefined.
/** The helper build of a release: its id, and the local file of each platform's helper once downloaded and checked. */
interface DownloadedBuild {
  id: string;
  artifactFor(platform: string): Promise<string | null>;
}

// rules: TS-39 exception — a `sha256sum` listing is lines of text, which a zod shape cannot express; a line that does not match is dropped.
/** Reads a `sha256sum` listing: the digest of each file name. */
function parseSums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.trim());
    if (match?.[1] && match[2]) sums.set(match[2], match[1]);
  }
  return sums;
}

async function sha256Of(path: string): Promise<string | undefined> {
  const file = Bun.file(path);
  if (!(await file.exists())) return undefined;
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of file.stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

/** Streams a release file to `path` and returns its digest; a file over `limit` bytes is refused. */
async function download(
  settings: HelperDownload,
  { name, path, limit, timeoutMs }: Fetched,
): Promise<string> {
  const url = `${settings.baseUrl}/${name}`;
  const response = await settings.fetch(url, AbortSignal.timeout(timeoutMs));
  if (!response.ok || response.body === null) throw new Error(`${url} answered ${response.status}`);
  const writer = Bun.file(path).writer();
  const hasher = new Bun.CryptoHasher("sha256");
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw new Error(`${url} is larger than ${limit} bytes`);
      hasher.update(chunk);
      writer.write(chunk);
    }
  } finally {
    await writer.end();
  }
  return hasher.digest("hex");
}

/** Replaces the sums file and the id by those of the release, or keeps the ones of the last run when the release cannot be reached. */
async function refreshIndex(settings: HelperDownload): Promise<Map<string, string>> {
  const sumsPath = join(settings.dir, SUMS_FILE);
  const idPath = join(settings.dir, ID_FILE);
  try {
    const scratch = await mkdtemp(join(settings.dir, "index-"));
    try {
      for (const name of [SUMS_FILE, ID_FILE]) {
        await download(settings, {
          name,
          path: join(scratch, name),
          limit: MAX_TEXT_BYTES,
          timeoutMs: TEXT_TIMEOUT_MS,
        });
      }
      const sums = parseSums(await Bun.file(join(scratch, SUMS_FILE)).text());
      if (sums.get(ID_FILE) !== (await sha256Of(join(scratch, ID_FILE)))) {
        throw new Error(`${ID_FILE} does not match ${SUMS_FILE}`);
      }
      await rename(join(scratch, SUMS_FILE), sumsPath);
      await rename(join(scratch, ID_FILE), idPath);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } catch (error) {
    if (!(await Bun.file(sumsPath).exists())) throw error;
    log.warn(`Using the helper index of the last run: ${errorMessage(error)}.`);
  }
  return parseSums(await Bun.file(sumsPath).text());
}

/** The local file of a platform's helper: the one in the cache when it still matches its digest, else downloaded afresh. */
async function helperFile(
  settings: HelperDownload,
  sums: Map<string, string>,
  platform: string,
): Promise<string | null> {
  const name = helperFileName(platform);
  const pinned = sums.get(name);
  if (!pinned) return null;
  const target = join(settings.dir, name);
  if ((await sha256Of(target)) === pinned) return target;
  const scratch = await mkdtemp(join(settings.dir, "helper-"));
  try {
    log.info(`Downloading ${name} from ${settings.baseUrl}.`);
    const digest = await download(settings, {
      name,
      path: join(scratch, name),
      limit: MAX_HELPER_BYTES,
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
    });
    if (digest !== pinned) throw new Error(`${name} has digest ${digest}, not ${pinned}`);
    await chmod(join(scratch, name), 0o755);
    await rename(join(scratch, name), target);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return target;
}

const pending = new Map<string, Promise<DownloadedBuild | null>>();

// @unit host.fetch-helper-build Fetch the helper build of this server's release
// A compiled server has no `dist/host`, so it takes the helpers from the release of its own version:
// `helper-id` and `HELPER-SHA256SUMS` first (the id must be known before a host is asked, and an
// unreachable release falls back to the copies of the last run), then a platform's helper the first time a host
// of it needs one. Each file streams to a private (0700) state folder under a size cap and a timeout,
// is checked against the sums, and is checked again before every use. The sums come from the same release as
// the files, so they guard a corrupt or truncated download, not a compromised release. The helper carries
// no `claude` or `codex` (`host-contents.test.ts`), so nothing here downloads one. Returns null when the
// release has no helper and none was downloaded before.
/** @public Run by `connectSsh` when no local helper build exists; tested with a stand-in release. */
export function fetchHelperBuild(
  options: Readonly<Partial<HelperDownload>> = {},
): Promise<DownloadedBuild | null> {
  const settings = { ...defaults(), ...options };
  const running =
    pending.get(settings.dir) ?? open(settings).finally(() => pending.delete(settings.dir));
  pending.set(settings.dir, running);
  return running;
}

async function open(settings: HelperDownload): Promise<DownloadedBuild | null> {
  await mkdir(settings.dir, { recursive: true, mode: PRIVATE });
  await chmod(settings.dir, PRIVATE);
  let sums: Map<string, string>;
  try {
    sums = await refreshIndex(settings);
  } catch (error) {
    log.warn(`Could not fetch the helper of ${settings.version}: ${errorMessage(error)}.`);
    return null;
  }
  const id = (await Bun.file(join(settings.dir, ID_FILE)).text()).trim();
  if (!/^[0-9a-f]{8,64}$/.test(id)) return null;
  return { id, artifactFor: (platform) => helperFile(settings, sums, platform) };
}
