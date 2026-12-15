import { PaneAdeError } from "@pane-ade/sdk";
import type { OpenRequest } from "@pane-ade/sdk/client";
import { z } from "zod";

// The args a bar entry, keymap binding or user command passes to `pane.new`; other keys are ignored.
const newPaneArgsSchema = z.object({
  type: z.string().min(1),
  config: z.record(z.string(), z.unknown()).optional(),
  placement: z.enum(["replace", "tab", "split", "float"]).optional(),
});

/**
 * Build the open request for `pane.new` from its args: `type` (the pane type to
 * create), `config` (its config, an object) and `placement` (`replace`, `tab`,
 * `split` or `float`; omitted, the kernel's default applies).
 * Throws PaneAdeError when type is missing, config is not an object, or placement is unknown.
 */
export function newPaneRequest(args: Readonly<Record<string, unknown>> | undefined): OpenRequest {
  const parsed = newPaneArgsSchema.safeParse(args ?? {});
  if (!parsed.success) {
    throw new PaneAdeError(
      `pane.new takes type (the pane type, such as terminal), config (an object) and placement (replace, tab, split or float): ${parsed.error.message}`,
    );
  }
  const { type, config, placement } = parsed.data;
  return {
    target: { kind: "pane", type, ...(config === undefined ? {} : { config }) },
    ...(placement === undefined ? {} : { placement }),
    duplicate: true,
  };
}
