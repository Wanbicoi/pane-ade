/** @public The agents contract: the service key and the record view. */
export {
  AGENTS,
  type AgentRecordView,
  type AgentsService,
  agentRecordSchema,
  agentsChanged,
} from "./contract/index.ts";
export { agentsManifest } from "./manifest.ts";
