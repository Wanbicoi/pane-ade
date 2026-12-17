import type { CommandMeta, PaneDefinition } from "@pane-ade/core";
import { contractCompatible, type ServiceContract } from "./contract.ts";

/** @public Contract for user panes. */
export type ContractVersion = ServiceContract["version"];

/**
 * The pane contract this pane-ade provides. An additive change (a new export, a new method on
 * `ctx`) bumps `minor`; a removed or changed one bumps `major`. `bun run verify` compares the pane
 * API with `packages/sdk/pane-api/` and fails when the bump is missing.
 */
export const CONTRACT_VERSION: ContractVersion = { major: 1, minor: 0 };

export interface PaneManifest {
  id: string;
  version: string;
  contract: ContractVersion;
  panes?: Readonly<Record<string, PaneDefinition>>;
  commands?: readonly CommandMeta[];
}

/** Read a `"major.minor"` text, such as a pane's `package.json` carries; null for anything else. */
export function parseContractVersion(text: string): ContractVersion | null {
  const match = /^(\d+)\.(\d+)$/.exec(text);
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}

// @unit sdk.contract-problem Say why a pane's contract is refused, or null when it is accepted
// The pane side of the same rule a service follows (`sdk.contract-compatible`): the host must
// share the pane's major and provide at least its minor. The text names both versions and
// who has to move, so a refused pane's owner knows what to do.
export function contractProblem(
  wanted: ContractVersion,
  provided: ContractVersion = CONTRACT_VERSION,
): string | null {
  if (contractCompatible(provided, wanted)) return null;
  const need = `${wanted.major}.${wanted.minor}`;
  const have = `${provided.major}.${provided.minor}`;
  const fix =
    wanted.major < provided.major
      ? `update the pane to contract ${provided.major}.x`
      : "update pane-ade";
  return `needs pane contract ${need}, this pane-ade provides ${have}: ${fix}`;
}
