import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerPaneRegistry } from "@pane-ade/composition/server";
import type { ServerPaneDefinition } from "@pane-ade/sdk/server";
import { BUILTIN_CHILDREN } from "./children.ts";

/** A value that answers every property and call with another one, so a hook runs to its end. */
function inert(): unknown {
  const target = () => undefined;
  return new Proxy(target, {
    get: (_, property) => (property === "then" ? undefined : inert()),
    apply: () => inert(),
  });
}

/** The services a child asks its host for while it starts. */
async function servicesAsked(child: string): Promise<string[]> {
  const asked = new Set<string>();
  const dataDir = mkdtempSync(join(tmpdir(), "pane-ade-child-services-"));
  const ctx = new Proxy(
    {},
    {
      get: (_, property) => {
        if (property === "dataDir") return dataDir;
        if (property !== "services") return inert();
        return {
          get: (key: { id: string }) => {
            asked.add(key.id);
            return inert();
          },
        };
      },
    },
  );
  const load = BUILTIN_CHILDREN[child];
  if (!load) throw new Error(`no built-in child "${child}"`);
  const definition = ((await load()) as { default: ServerPaneDefinition }).default;
  try {
    await definition.services?.(ctx as never);
  } finally {
    // The agents and terminal panes open their database in `services` and hand the test no way
    // to close it; Windows refuses to delete an open file, so the folder is left to the temp
    // cleaner. Gone when a pane's `services` returns a handle that closes what it opened.
    if (process.platform !== "win32") rmSync(dataDir, { recursive: true, force: true });
  }
  return [...asked].sort();
}

describe("a child process only asks for the services its manifest requires", () => {
  const withChild = createServerPaneRegistry()
    .manifests()
    .filter((manifest) => manifest.process !== undefined);

  test("the built-in children are found", () => {
    expect(withChild.length).toBeGreaterThan(0);
  });

  test("every child a manifest names is in the registry, and each registry id is named", () => {
    const named = withChild.map((manifest) => manifest.process?.child ?? "").sort();
    expect(Object.keys(BUILTIN_CHILDREN).sort()).toEqual(named);
  });

  for (const manifest of withChild) {
    test(manifest.id, async () => {
      // A call to a service the manifest did not declare fails at run time with
      // UNDECLARED_SERVICE, which no type check or other test of the child sees.
      const asked = await servicesAsked(manifest.process?.child ?? "");
      const declared = (manifest.requires ?? []).map((key) => key.id);
      expect(asked.filter((id) => !declared.includes(id))).toEqual([]);
    });
  }
});
