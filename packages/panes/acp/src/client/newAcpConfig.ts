import { PaneAdeError } from "@pane-ade/sdk";
import { z } from "zod";
import { acpPaneConfigSchema } from "../shared/pane.ts";

// NOTE: A plain object, not the strict pane schema: keys other than these are ignored.
const launchArgsSchema = z.object(
  acpPaneConfigSchema.pick({
    agent: true,
    backend: true,
    cwd: true,
    options: true,
    autoContinue: true,
    cards: true,
  }).shape,
);
type LaunchConfig = z.infer<typeof launchArgsSchema>;

export function newAcpConfig(args: Record<string, unknown> | undefined): LaunchConfig {
  const parsed = launchArgsSchema.safeParse(args ?? {});
  if (!parsed.success) {
    throw new PaneAdeError(
      `pane.newAcp args take agent (claude or codex), backend ({ command, args, env }), cwd, options, autoContinue and cards: ${parsed.error.message}`,
    );
  }
  const { agent, backend, cwd, options, autoContinue, cards } = parsed.data;
  return {
    ...(agent === undefined ? {} : { agent }),
    ...(backend === undefined ? {} : { backend }),
    ...(cwd === undefined ? {} : { cwd }),
    ...(options === undefined ? {} : { options }),
    ...(autoContinue === undefined ? {} : { autoContinue }),
    ...(cards === undefined ? {} : { cards }),
  };
}
