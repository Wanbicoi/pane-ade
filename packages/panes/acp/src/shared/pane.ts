import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";
import { type AcpAgent, acpAgentSchema, acpOptionValuesSchema } from "./contract/index.ts";

export const DEFAULT_ACP_AGENT: AcpAgent = "claude";

const backendConfigSchema = z.strictObject({
  command: z.string().min(1).meta({
    description: "The program to run, for example `opencode`. It must speak ACP over stdio.",
  }),
  args: z
    .array(z.string())
    .default([])
    .meta({ description: 'Arguments for the program, for example `["acp"]` for opencode.' }),
  env: z
    .record(z.string(), z.string())
    .default({})
    .meta({ description: "Environment variables added to the program's environment." }),
});

export const acpPaneConfigSchema = z.strictObject({
  agent: acpAgentSchema.optional().meta({
    description:
      "The agent whose adapter ships with pane-ade that this pane talks to: `claude` (the default) or `codex`. Ignored when `backend` is set.",
  }),
  backend: backendConfigSchema.optional().meta({
    description:
      "The program this pane talks to, instead of an adapter that ships with pane-ade. Without it the pane runs the adapter of `agent`.",
  }),
  cwd: z.string().optional().meta({
    description:
      "The directory the agent works in. A relative path is resolved against the workspace root; without it the root itself.",
  }),
  session: z.string().optional().meta({
    description:
      "The id of the agent session to continue when the pane first starts. The pane writes the session it runs here as it starts, so a closed pane reopened from this config continues that chat. Once the pane has run, it continues its own latest session instead. A duplicate drops it.",
  }),
  autoContinue: z.boolean().optional().meta({
    description:
      "When true, a restart of pane-ade that interrupted a running turn sends the agent `continue` once the session is loaded again. Needs an agent that can load sessions. Default `false`.",
  }),
  cards: z.boolean().optional().meta({
    description:
      "When true (the default), the agent can show interactive cards in the chat (the `show_ui` tool, served over the chat's own connection) and is asked to end reviews, summaries and decisions with one; a click on a card is sent as your next message. False starts the session without the tool and the rule. Needs an agent that takes MCP servers over ACP; the chat header's Cards item flips it.",
  }),
  options: acpOptionValuesSchema.optional().meta({
    description:
      "The value each option the agent offers held when the pane last changed it, keyed by the option's id: a select option's value id (for example `opus` for `model`, `high` for `effort`) or a boolean. Each is selected when the session starts, the model first; a value the agent does not offer is skipped. `mode` also selects a permission mode the agent offers without an option. Picking an option in the pane updates it; a `pane.newAcp` launcher can seed it.",
  }),
});

export type AcpPaneConfig = z.infer<typeof acpPaneConfigSchema>;

export const acpPaneDefinition: PaneDefinition<"acp", AcpPaneConfig> = {
  type: "acp",
  defaultConfig: {},
  configSchema: acpPaneConfigSchema,
  traits: { narrow: true },
  // `session` only seeds the pane's first start; a copy is a new chat, not a replay of it.
  duplicateConfig: ({ session: _session, ...kept }) => kept,
};

export const acpSubagentPaneConfigSchema = z.strictObject({
  parentPane: z.string().meta({
    description: "The id of the agent chat pane whose agent runs the subagent.",
  }),
  sessionId: z.string().meta({
    description:
      "The subagent's session id, as the chat's agent announced it. The viewer is read-only; once the chat ends, it shows that the subagent is gone.",
  }),
});

type AcpSubagentPaneConfig = z.infer<typeof acpSubagentPaneConfigSchema>;

export const acpSubagentPaneDefinition: PaneDefinition<"subagent", AcpSubagentPaneConfig> = {
  type: "subagent",
  defaultConfig: { parentPane: "", sessionId: "" },
  configSchema: acpSubagentPaneConfigSchema,
  traits: { narrow: true },
};
