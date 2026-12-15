import { z } from "zod";

export const terminalConfigSchema = z
  .strictObject({
    gpuAcceleration: z.boolean().default(true).meta({
      description:
        "Use xterm's WebGL renderer on desktop when available. False uses the DOM renderer. Changes apply live; mobile always uses DOM.",
    }),
    shell: z.string().nullable().default(null).meta({
      description: "The shell program new terminals start. `null` uses the system's default shell.",
    }),
  })
  .prefault({})
  .meta({ description: "Terminal panes." });

export type TerminalConfig = z.infer<typeof terminalConfigSchema>;
