import type { ConformanceSuite } from "@pane-ade/sdk/server";
import { ACP_CONTRACT, type AcpService } from "../shared/contract/index.ts";

async function rejects(run: () => Promise<unknown>, what: string): Promise<void> {
  try {
    await run();
  } catch {
    return;
  }
  throw new Error(`${what}: expected a rejection`);
}

// @unit acp.conformance-suite Behavioral checks every ACP provider must pass
// Runs against the built-in in `bun test` and against a user replacement through
// `pane-ade check-contract acp`. The checks name panes and requests no session
// ever opened, so they need no agent.
/** @public Checked by `pane-ade check-contract acp`. */
export const acpConformance: ConformanceSuite<AcpService> = {
  contract: ACP_CONTRACT,
  checks: [
    {
      name: "snapshot of a pane with no session is null",
      async run(service) {
        if ((await service.snapshot("conformance-none")) !== null) {
          throw new Error("expected null");
        }
      },
    },
    {
      name: "prompt, cancel, answer and readImage refuse a pane with no session",
      async run(service) {
        await rejects(() => service.prompt("conformance-none", "hi", [], []), "prompt");
        await rejects(() => service.cancel("conformance-none"), "cancel");
        await rejects(() => service.answer("conformance-none", "p:1", null), "answer");
        await rejects(
          () => service.setConfigOption("conformance-none", "model", "opus"),
          "setConfigOption",
        );
        await rejects(() => service.readImage("conformance-none", "/a.png"), "readImage");
      },
    },
    {
      name: "close of a pane with no session resolves",
      run: (service) => service.close("conformance-none"),
    },
  ],
};
