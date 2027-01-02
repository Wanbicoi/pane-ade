import type { PaneAdeConfig } from "@pane-ade/core";

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function isIpv4Loopback(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  const valid = octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255);
  return valid && octets[0] === 127;
}

const LOOPBACK_ORIGIN_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/** True for a loopback host or address (`localhost`, `127.x`, `::1`, or an IPv4-mapped one). */
export function isLoopbackHost(host: string): boolean {
  const normalized = stripBrackets(host).toLowerCase();
  if (normalized === "localhost" || normalized === "::1") return true;
  const mapped = normalized.startsWith("::ffff:") ? normalized.slice("::ffff:".length) : normalized;
  return isIpv4Loopback(mapped);
}

function effectivePort(url: URL): number {
  if (url.port !== "") return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

// @unit server.is-configured-origin Match an origin against the config's allowedOrigins
function isConfiguredOrigin(url: URL, config: PaneAdeConfig): boolean {
  return config.allowedOrigins.includes(url.origin);
}

// @unit server.is-allowed-origin Accept only same-port loopback, configured-host or listed origins
export function isAllowedOrigin(request: Request, config: PaneAdeConfig): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return false;
  if (url.username !== "" || url.password !== "") return false;

  // @call server.is-configured-origin Accept an origin the config lists
  if (isConfiguredOrigin(url, config)) return true;

  if (url.protocol !== "http:") return false;
  if (effectivePort(url) !== config.port) return false;
  const originHost = stripBrackets(url.hostname).toLowerCase();
  if (LOOPBACK_ORIGIN_HOSTS.has(originHost)) return true;
  return isLoopbackHost(config.host) && originHost === stripBrackets(config.host).toLowerCase();
}
