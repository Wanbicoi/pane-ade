import type { Migration } from "@pane-ade/db";
import { Migration0001 } from "./0001_settings_workspaces.ts";
import { Migration0002 } from "./0002_workspace_parent.ts";
import { Migration0003 } from "./0003_drop_workspace_parent.ts";
import { Migration0004 } from "./0004_workspace_host.ts";
import { Migration0005 } from "./0005_workspace_icon.ts";

export const workspaceMigrations: Record<string, Migration> = {
  "0001_settings_workspaces": Migration0001,
  "0002_workspace_parent": Migration0002,
  "0003_drop_workspace_parent": Migration0003,
  "0004_workspace_host": Migration0004,
  "0005_workspace_icon": Migration0005,
};
