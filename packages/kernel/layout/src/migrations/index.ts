import type { Migration } from "@pane-ade/db";
import { Migration0002 } from "./0002_layout.ts";
import { Migration0005 } from "./0005_floating_panes.ts";
import { Migration0007 } from "./0007_drop_float_geometry.ts";
import { Migration0008 } from "./0008_stack_leaves.ts";
import { Migration0009 } from "./0009_dock.ts";
import { Migration0010 } from "./0010_reseed_empty_dock.ts";
import { Migration0011 } from "./0011_stack_tabs.ts";
import { Migration0012 } from "./0012_mobile_views.ts";
import { Migration0013 } from "./0013_pane_opened_by.ts";
import { Migration0014 } from "./0014_pane_opened_by_request.ts";
import { Migration0015 } from "./0015_drop_pane_opened_by_request.ts";
import { Migration0016 } from "./0016_surfaces.ts";
import { Migration0017 } from "./0017_float_surfaces.ts";
import { Migration0018 } from "./0018_surface_rows.ts";
import { Migration0019 } from "./0019_split_groups.ts";

export const layoutMigrations: Record<string, Migration> = {
  "0002_layout": Migration0002,
  "0005_floating_panes": Migration0005,
  "0007_drop_float_geometry": Migration0007,
  "0008_stack_leaves": Migration0008,
  "0009_dock": Migration0009,
  "0010_reseed_empty_dock": Migration0010,
  "0011_stack_tabs": Migration0011,
  "0012_mobile_views": Migration0012,
  "0013_pane_opened_by": Migration0013,
  "0014_pane_opened_by_request": Migration0014,
  "0015_drop_pane_opened_by_request": Migration0015,
  "0016_surfaces": Migration0016,
  "0017_float_surfaces": Migration0017,
  "0018_surface_rows": Migration0018,
  "0019_split_groups": Migration0019,
};
