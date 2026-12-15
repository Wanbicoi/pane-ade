import { acpConformance } from "@pane-ade/panes-acp/conformance";
import { agentsConformance } from "@pane-ade/panes-agents/conformance";
import { explorerConformance } from "@pane-ade/panes-explorer/conformance";
import { gitConformance } from "@pane-ade/panes-git/conformance";
import { terminalConformance } from "@pane-ade/panes-terminal/conformance";
import type { ConformanceSuite } from "@pane-ade/sdk/server";

// biome-ignore lint/suspicious/noExplicitAny: a registry of suites over different service types
type AnySuite = ConformanceSuite<any, any>;

const SUITES: Readonly<Record<string, AnySuite>> = {
  acp: acpConformance,
  agents: agentsConformance,
  "explorer.watch": explorerConformance,
  git: gitConformance,
  terminal: terminalConformance,
};

// @unit composition.conformance-suite Find the conformance suite for a built-in service id
// Undefined when the service has no suite yet, which `pane-ade
// check-contract` reports instead of passing silently.
export function conformanceSuite(serviceId: string): AnySuite | undefined {
  return SUITES[serviceId];
}

export function conformanceSuiteIds(): readonly string[] {
  return Object.keys(SUITES);
}
