import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { HOST_MODULES, hostImportMap, hostModuleFile, hostModuleStub } from "./host-modules.ts";

describe("host modules", () => {
  test("the shell's import map matches the loader's host modules", async () => {
    const html = await Bun.file(join(import.meta.dir, "../../../apps/client/index.html")).text();
    const match = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
    expect(match).not.toBeNull();
    expect(JSON.parse(match?.[1] ?? "{}")).toEqual({ imports: hostImportMap() });
  });

  test("every host module has a distinct file name without separators", () => {
    const files = HOST_MODULES.map(hostModuleFile);
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) expect(file).not.toContain("/");
  });

  test("the react stub re-exports the host's hooks", async () => {
    const stub = await hostModuleStub("react");
    expect(stub).toContain("export const useState = m.useState;");
    expect(stub).toContain("export default m.default ?? m;");
  });

  test("the ui stub lists exports of the browser kernel without importing it", async () => {
    const stub = await hostModuleStub("@pane-ade/ui");
    for (const name of ["useClientState", "workbench", "callPane", "Button"]) {
      expect(stub).toContain(`export const ${name} = m.${name};`);
    }
    // The shell's half of the host is not part of what a pane may import.
    expect(stub).not.toContain("ErrorBoundary");
    expect(stub).not.toContain("createClientRuntime");
  });

  test("the sdk stubs expose the shared and client contract values", async () => {
    expect(await hostModuleStub("@pane-ade/sdk")).toContain(
      "export const CONTRACT_VERSION = m.CONTRACT_VERSION;",
    );
    expect(await hostModuleStub("@pane-ade/sdk/client")).toContain("fuzzyScore");
  });
});
