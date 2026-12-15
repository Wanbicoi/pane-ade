import type { Migration } from "kysely";
import { Migration0004 } from "./0004_agents.ts";
import { Migration0008 } from "./0008_agents_own_storage.ts";

export const agentMigrations: Record<string, Migration> = {
  "0004_agents": Migration0004,
  "0008_agents_own_storage": Migration0008,
};
