import { describe, expect, test } from "bun:test";
import { paneSurface } from "./pane-api-surface.ts";

describe("the pane API read from the compiler", () => {
  const surface = paneSurface();

  test("holds an export of each entry point a pane imports", () => {
    for (const key of [
      "@pane-ade/sdk :: CONTRACT_VERSION",
      "@pane-ade/sdk/client :: ClientManifest",
      "@pane-ade/sdk/server :: defineServerPane",
      "@pane-ade/ui :: Button",
    ]) {
      expect(surface[key]).toBeDefined();
    }
  });

  test("shows a signature without its body or comments", () => {
    const text = surface["@pane-ade/sdk :: contractProblem"] ?? "";
    expect(text).toContain("declare function contractProblem(wanted: ContractVersion");
    expect(text).not.toContain("return");
    expect(text).not.toContain("@unit");
  });

  test("writes the declarations an export names beside the exports, once per entry point", () => {
    expect(surface["@pane-ade/sdk :: contractProblem"]).toContain("// uses ");
    expect(
      surface["@pane-ade/sdk :: ~packages/sdk/src/shared/manifest.ts#ContractVersion"],
    ).toContain("ServiceContract");
    // `ServiceContract` lives in another file than `ContractVersion`: the import is followed.
    expect(
      surface["@pane-ade/sdk :: ~packages/sdk/src/shared/contract.ts#ServiceContract"],
    ).toContain("interface ServiceContract");
  });

  test("keeps a new prop visible as a change to the declaration of its component", () => {
    const text = surface["@pane-ade/ui :: Button"] ?? "";
    expect(text).toContain("ButtonVariant");
    expect(text).toContain("variant?:");
  });

  test("reads a type a pane takes from another workspace package", () => {
    expect(surface["@pane-ade/sdk :: CommandMeta"]).toContain("CommandMeta");
    expect(surface["@pane-ade/sdk :: CommandMeta"]).not.toContain("// from");
  });

  test("marks an export from an installed library instead of reading it", () => {
    expect(surface["@pane-ade/sdk/server :: z"]).toBe("// from zod");
  });
});
