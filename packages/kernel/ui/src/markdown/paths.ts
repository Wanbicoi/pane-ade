import { isAbsoluteWirePath, resolveWirePath } from "@pane-ade/core";
import { fileContentUrl } from "../api.ts";
import { DRIVE, type FileLink, parseFileLink } from "./file-link.ts";

type MarkdownLinkTarget =
  | { kind: "anchor"; id: string }
  | { kind: "external"; href: string }
  | { kind: "file"; target: FileLink; resolvable: boolean }
  | { kind: "blocked" };

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// A drive letter (`C:/`, `C:\`) matches the scheme shape but is a Windows path.

function isSchemeHref(href: string): boolean {
  return SCHEME.test(href) && !DRIVE.test(href);
}

function isExternalHref(href: string): boolean {
  if (href.startsWith("//")) return true;
  const match = SCHEME.exec(href);
  return match !== null && EXTERNAL_PROTOCOLS.has(match[0].toLowerCase());
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// @unit ui.split-path-and-hash Split an href into a filesystem path and a hash
function splitPathAndHash(href: string): { pathname: string; hash: string } {
  const hashIndex = href.indexOf("#");
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = withoutHash.indexOf("?");
  const pathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  return { pathname: decodePath(pathname), hash };
}

// @unit ui.classify-markdown-link Classify a markdown link target
// File targets stay parsed but unresolved so the opener can resolve
// them once. `resolvable` preserves the preview's rule that a relative link
// needs an absolute markdown path to anchor to.
export function classifyMarkdownLink(
  markdownPath: string | null,
  href: string,
): MarkdownLinkTarget {
  const value = href.trim();
  if (value.length === 0) return { kind: "blocked" };

  if (value.startsWith("#")) {
    const id = decodePath(value.slice(1));
    return id.length > 0 ? { kind: "anchor", id } : { kind: "blocked" };
  }

  if (isExternalHref(value)) return { kind: "external", href: value };

  if (isSchemeHref(value)) return { kind: "blocked" };

  const target = parseFileLink(value);
  if (!target) return { kind: "blocked" };

  return {
    kind: "file",
    target,
    resolvable:
      isAbsoluteWirePath(target.path) ||
      (markdownPath !== null && isAbsoluteWirePath(markdownPath)),
  };
}

// @unit ui.resolve-image-source Resolve a markdown image source to a browser URL
// A file image is a file of the workspace's host, so without a workspace there
// is nothing to read it from.
export function resolveImageSource(
  markdownPath: string | null,
  src: string,
  workspaceId: string | null,
): string | null {
  const value = src.trim();
  if (value.length === 0) return null;
  if (isExternalHref(value)) return value;
  if (isSchemeHref(value)) return null;
  if (value.startsWith("/api/")) return value;
  if (workspaceId === null) return null;

  const { pathname } = splitPathAndHash(value);
  if (pathname.length === 0) return null;

  if (isAbsoluteWirePath(pathname)) {
    return fileContentUrl(resolveWirePath("/", pathname), workspaceId);
  }
  if (!markdownPath || !isAbsoluteWirePath(markdownPath)) return null;
  return fileContentUrl(
    resolveWirePath(resolveWirePath(markdownPath, ".."), pathname),
    workspaceId,
  );
}
