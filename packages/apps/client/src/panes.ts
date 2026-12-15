import { BUILTIN_CATALOG, type Catalog, createCatalog, type PaneSet } from "@pane-ade/composition";
import { errorMessage, type PaneManifest } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { reportError } from "@pane-ade/ui";
import { reportPaneError } from "@pane-ade/ui/host";
import { z } from "zod";
import { registerHostModules } from "./host.ts";

const paneListingSchema = z.object({
  id: z.string(),
  slot: z.string().nullable(),
  client: z.string().nullable(),
});

type PaneListing = z.infer<typeof paneListingSchema>;

const paneListSchema = z.object({ userPanes: z.array(paneListingSchema).optional() });

interface ClientPanes {
  replaced: ReadonlySet<string>;
  manifests: readonly ClientManifest[];
  catalog: Catalog;
}

const NONE: ClientPanes = {
  replaced: new Set(),
  manifests: [],
  catalog: BUILTIN_CATALOG,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * NOTE: A bundle's default export is a client manifest. Its views and handlers are
 * functions, so only the identity the loader checks can be narrowed.
 */
function isClientManifest(value: unknown): value is ClientManifest {
  return isRecord(value) && typeof value.id === "string";
}

function sharedSet(panes: readonly { slot: string | null; manifest: PaneManifest }[]): PaneSet {
  const replace: Record<string, PaneManifest> = {};
  const add: PaneManifest[] = [];
  for (const { slot, manifest } of panes) {
    if (slot === null) add.push(manifest);
    else replace[slot] = manifest;
  }
  return { replace, add };
}

async function listPanePackages(): Promise<PaneListing[]> {
  try {
    const response = await fetch("/api/user-panes");
    if (!response.ok) return [];
    const body = paneListSchema.safeParse(await response.json());
    return body.success ? (body.data.userPanes ?? []) : [];
  } catch {
    return [];
  }
}

function fail(id: string, message: string, cause?: unknown): void {
  const detail = cause === undefined ? message : `${message}: ${errorMessage(cause)}`;
  reportError(new Error(message, { cause }), { source: `pane.${id}`, key: `pane.${id}` });
  reportPaneError(id, detail);
}

// @unit client.load-panes Load the user pane bundles the server serves
// Imports each bundle, installs its manifest into the shared catalog,
// and returns the client manifests to compose next to the built-ins. A bundle
// that fails to import, or collides with the catalog, is reported to the
// the server log and skipped, so the built-in it targeted stays.
export async function loadClientPanes(): Promise<ClientPanes> {
  const listing = await listPanePackages();
  if (listing.length === 0) return NONE;

  registerHostModules();
  const accepted: { slot: string | null; manifest: ClientManifest }[] = [];
  for (const pane of listing) {
    if (pane.client === null) continue;
    try {
      const loaded: unknown = await import(/* @vite-ignore */ pane.client);
      const manifest = isRecord(loaded) ? loaded.default : undefined;
      if (!isClientManifest(manifest) || manifest.id !== pane.id) {
        throw new Error("the client entry must default-export a ClientManifest with the pane id");
      }
      // A collision throws here and drops only this pane, not the catalog.
      createCatalog(sharedSet([...accepted, { slot: pane.slot, manifest }]));
      accepted.push({ slot: pane.slot, manifest });
    } catch (error) {
      fail(pane.id, "failed to load in the browser", error);
    }
  }
  return {
    replaced: new Set(accepted.flatMap((entry) => (entry.slot ? [entry.slot] : []))),
    manifests: accepted.map((entry) => entry.manifest),
    catalog: createCatalog(sharedSet(accepted)),
  };
}
