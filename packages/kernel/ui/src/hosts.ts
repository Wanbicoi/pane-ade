import {
  defaultHostSchema,
  type HostConfig,
  hostsConfigSchema,
  LOCAL_HOST_ID,
} from "@pane-ade/core";
import { z } from "zod";
import { clientState } from "./active.ts";

interface HostChoice {
  name: string;
  where: string;
  isDefault: boolean;
}

const workspaceSectionSchema = z.looseObject({ defaultHost: defaultHostSchema });

// @unit ui.default-host-name Read the host a new workspace gets from the client's config
export function defaultHostName(): string {
  const sections = clientState().config?.sections ?? {};
  const parsed = workspaceSectionSchema.safeParse(sections.workspace ?? {});
  return parsed.success ? parsed.data.defaultHost : LOCAL_HOST_ID;
}

export function namedHost(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function hostParam(host: string | undefined): { host?: string } {
  return host === undefined ? {} : { host };
}

function hostWhere(host: HostConfig): string {
  if (host.type === "ssh") return host.destination;
  return `WSL ${host.distro}${host.user === undefined ? "" : ` as ${host.user}`}`;
}

// @unit ui.host-choices List the hosts a workspace can run on
// `local` is always there; the others come from the `hosts` config. The default
// comes first, so choosing it is one keypress. A default that names no known host
// is listed too, marked, so a misspelt `workspace.defaultHost` shows up here instead
// of failing later.
export function hostChoices(): HostChoice[] {
  const sections = clientState().config?.sections ?? {};
  const parsed = hostsConfigSchema.safeParse(sections.hosts);
  const configured = parsed.success ? parsed.data : {};
  // @call ui.default-host-name Find the default
  const defaultName = defaultHostName();
  const known = [
    { name: LOCAL_HOST_ID, where: "this machine, as your own user" },
    ...Object.entries(configured).map(([name, host]) => ({ name, where: hostWhere(host) })),
  ];
  const all = known.some((choice) => choice.name === defaultName)
    ? known
    : [...known, { name: defaultName, where: "not defined in hosts" }];
  const choices = all.map((choice) => ({ ...choice, isDefault: choice.name === defaultName }));
  return [...choices].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}
