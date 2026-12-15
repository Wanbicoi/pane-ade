import type { runtimeConfigSchema } from "@pane-ade/core/schema";
import type { z } from "zod";
import type { layoutErrorSchema, stateConfig, stateSnapshot } from "./push.ts";

export type Snapshot = z.infer<typeof stateSnapshot>;

export type LayoutError = z.infer<typeof layoutErrorSchema>;

export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>;

export type ConfigPush = z.infer<typeof stateConfig>;
