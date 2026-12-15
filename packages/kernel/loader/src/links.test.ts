import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  directoryLinkType,
  embeddedContractEntries,
  linkContracts,
  linkHostPackages,
  writeHostSources,
} from "./links.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-links-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const shim = (id: string) => join(dir, "node_modules", "@pane-ade", "contracts", `${id}.ts`);

describe("directoryLinkType", () => {
  test("is a junction on Windows and a dir symlink elsewhere", () => {
    expect(directoryLinkType("win32")).toBe("junction");
    expect(directoryLinkType("linux")).toBe("dir");
    expect(directoryLinkType("darwin")).toBe("dir");
  });
});

describe("linkHostPackages", () => {
  test("links the host kysely beside the @pane-ade packages", () => {
    linkHostPackages(dir);
    const kysely = join(dir, "node_modules", "kysely");
    expect(existsSync(join(kysely, "package.json"))).toBe(true);
    expect(readlinkSync(kysely)).toContain("kysely");
    expect(existsSync(join(dir, "node_modules", "@pane-ade", "sdk", "package.json"))).toBe(true);
  });

  test("a second run keeps the links and repairs a link to the wrong place", () => {
    linkHostPackages(dir);
    const sdk = join(dir, "node_modules", "@pane-ade", "sdk");
    const before = realpathSync(sdk);
    linkHostPackages(dir);
    expect(realpathSync(sdk)).toBe(before);
    rmSync(sdk, { recursive: true, force: true });
    symlinkSync(dir, sdk, directoryLinkType(process.platform));
    linkHostPackages(dir);
    expect(realpathSync(sdk)).toBe(before);
  });
});

describe("linkContracts", () => {
  test("writes a package with a wildcard export and one shim per id", () => {
    linkContracts(dir, { git: "/host/git.ts" }, { weather: "/user/weather/contract.ts" });
    const pkg = JSON.parse(
      readFileSync(join(dir, "node_modules", "@pane-ade", "contracts", "package.json"), "utf8"),
    );
    expect(pkg.exports).toEqual({ "./*": "./*.ts" });
    expect(readFileSync(shim("git"), "utf8")).toBe('export * from "/host/git.ts";\n');
    expect(readFileSync(shim("weather"), "utf8")).toBe(
      'export * from "/user/weather/contract.ts";\n',
    );
  });

  test("a built-in wins over a user contract with the same id", () => {
    linkContracts(dir, { git: "/host/git.ts" }, { git: "/user/git.ts" });
    expect(readFileSync(shim("git"), "utf8")).toContain("/host/git.ts");
  });

  test("a shim for a contract that disappeared is removed", () => {
    linkContracts(dir, {}, { weather: "/user/weather.ts" });
    expect(existsSync(shim("weather"))).toBe(true);
    linkContracts(dir, {}, {});
    expect(existsSync(shim("weather"))).toBe(false);
  });
});

describe("embeddedContractEntries", () => {
  test("names the written file of each embedded contract by service id, and nothing from source", () => {
    const sources = {
      "@pane-ade/contract-sources/git.ts": "/embedded/git.ts",
      "@pane-ade/contract-sources/terminal.ts": "/embedded/terminal.ts",
      "@pane-ade/sdk/src/index.ts": "/embedded/sdk.ts",
    };
    expect(embeddedContractEntries(dir, sources)).toEqual({
      git: join(dir, "node_modules", "@pane-ade", "contract-sources", "git.ts"),
      terminal: join(dir, "node_modules", "@pane-ade", "contract-sources", "terminal.ts"),
    });
    expect(embeddedContractEntries(dir, {})).toEqual({});
  });
});

describe("writeHostSources", () => {
  const source = (name: string, text: string): string => {
    const file = join(dir, "embedded", name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
    return file;
  };

  test("writes each embedded file under node_modules, a plain package too, and rewrites a changed one", () => {
    writeHostSources(dir, { "kysely/dist/index.d.ts": source("k.ts", "export {};\n") });
    expect(readFileSync(join(dir, "node_modules", "kysely", "dist", "index.d.ts"), "utf8")).toBe(
      "export {};\n",
    );

    writeHostSources(dir, { "@pane-ade/sdk/src/a.ts": source("a.ts", "export const a = 1;\n") });
    const written = join(dir, "node_modules", "@pane-ade", "sdk", "src", "a.ts");
    expect(readFileSync(written, "utf8")).toBe("export const a = 1;\n");

    writeHostSources(dir, { "@pane-ade/sdk/src/a.ts": source("a.ts", "export const a = 2;\n") });
    expect(readFileSync(written, "utf8")).toBe("export const a = 2;\n");
  });

  test("leaves a package folder that is a real install alone", () => {
    const real = join(dir, "node_modules", "kysely");
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, "package.json"), '{"name":"kysely","main":"index.js"}');
    writeFileSync(join(real, "index.js"), "module.exports = 1;");

    writeHostSources(dir, {
      "kysely/package.json": source("p.json", '{"name":"kysely"}'),
      "kysely/dist/index.d.ts": source("k.ts", "export {};\n"),
    });

    expect(readFileSync(join(real, "package.json"), "utf8")).toContain("index.js");
    expect(existsSync(join(real, "dist"))).toBe(false);
  });

  test("writes every file of a new package", () => {
    writeHostSources(dir, {
      "kysely/package.json": source("p.json", "{}"),
      "kysely/dist/a.d.ts": source("a.ts", "a"),
      "kysely/dist/b.d.ts": source("b.ts", "b"),
    });
    expect(existsSync(join(dir, "node_modules", "kysely", "dist", "b.d.ts"))).toBe(true);
  });

  test("prunes what an earlier run wrote and a later one no longer embeds", () => {
    writeHostSources(dir, {
      "@pane-ade/contract-sources/git.ts": source("g.ts", "export {};\n"),
      "@pane-ade/contract-sources/acp.ts": source("a.ts", "export {};\n"),
    });
    const sources = join(dir, "node_modules", "@pane-ade", "contract-sources");
    expect(existsSync(join(sources, "git.ts"))).toBe(true);

    writeHostSources(dir, { "@pane-ade/contract-sources/acp.ts": source("a.ts", "export {};\n") });
    expect(existsSync(join(sources, "git.ts"))).toBe(false);
    expect(existsSync(join(sources, "acp.ts"))).toBe(true);

    writeHostSources(dir, {});
    expect(existsSync(sources)).toBe(false);
  });

  // A link to a checkout is removed itself: not written through, and not walked and emptied.
  function replacesLinkToCheckout(): void {
    const checkout = join(dir, "checkout");
    mkdirSync(checkout);
    writeFileSync(join(checkout, "keep.ts"), "kept");
    mkdirSync(join(dir, "node_modules", "@pane-ade"), { recursive: true });
    symlinkSync(
      checkout,
      join(dir, "node_modules", "@pane-ade", "sdk"),
      directoryLinkType(process.platform),
    );

    writeHostSources(dir, { "@pane-ade/sdk/index.ts": source("i.ts", "x") });

    expect(existsSync(join(checkout, "index.ts"))).toBe(false);
    expect(readFileSync(join(checkout, "keep.ts"), "utf8")).toBe("kept");
    expect(readFileSync(join(dir, "node_modules", "@pane-ade", "sdk", "index.ts"), "utf8")).toBe(
      "x",
    );
  }

  test.skipIf(process.platform === "win32")(
    "replaces a symlink to a checkout",
    replacesLinkToCheckout,
  );
  test.skipIf(process.platform !== "win32")(
    "replaces a junction to a checkout",
    replacesLinkToCheckout,
  );
});
