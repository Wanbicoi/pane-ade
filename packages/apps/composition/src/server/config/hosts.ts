import { type ConfigSection, type HostsConfig, hostsConfigSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";

// @unit config.parse-hosts Validate the hosts config section
// Each host is named by what a workspace's `host` says, and describes how to
// reach it. `local` always exists and cannot be redefined.
export const hostsConfigSection: ConfigSection<HostsConfig> = zodConfigSection({
  globalOnly: true,
  key: "hosts",
  schema: hostsConfigSchema,
});

// @unit config.read-hosts Read the configured hosts from the hosts section
// The loader validated the section, so a missing or unexpected one is no hosts.
export function readHosts(sections: Record<string, unknown> | undefined): HostsConfig {
  return hostsConfigSection.parse(sections?.hosts) ?? {};
}
