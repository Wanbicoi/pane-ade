/*
 * What a compiled program carries that a source run reads from the repo. Inside
 * `bun build --compile` the host's own packages are modules of the binary, not files, so a
 * user pane's imports of them are answered from the binary by a runtime plugin, the export
 * names of the browser stubs come from a list made at build time, and the sources a pane
 * author's tools read for types are written out of the binary.
 */

interface EmbeddedHost {
  /** The host modules a pane's server and shared code imports, by specifier. */
  readonly modules: Readonly<Record<string, object>>;
  /** The export names of each module the browser stubs re-export, by specifier. */
  readonly exportNames: Readonly<Record<string, readonly string[]>>;
  /** The sources of the host packages, `kysely` and the pane contracts, by path under `node_modules/`, each a path `Bun.file` reads. */
  readonly sources: Readonly<Record<string, string>>;
}

let embedded: EmbeddedHost | undefined;

/** Called once by a compiled program's entry point, before it loads any pane. */
export function embedHost(host: EmbeddedHost): void {
  embedded = host;
  Bun.plugin({
    name: "pane-ade-host-modules",
    setup(build) {
      for (const [specifier, exports] of Object.entries(host.modules)) {
        build.module(specifier, () => ({ exports: { ...exports }, loader: "object" }));
      }
    },
  });
}

/** The compiled program's host, or undefined when running from source. */
export function embeddedHost(): EmbeddedHost | undefined {
  return embedded;
}
