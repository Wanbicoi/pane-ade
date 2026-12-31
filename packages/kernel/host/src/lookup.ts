import {
  type Host,
  type HostConfig,
  type HostLookup,
  type HostsConfig,
  LOCAL_HOST_ID,
} from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";
import type { HelperConnection } from "./connect.ts";
import { connectSsh } from "./ssh.ts";
import { connectWsl } from "./wsl.ts";

/** Reaches a configured host through the transport its `type` names. */
function connectConfiguredHost(id: string, config: HostConfig): Promise<HelperConnection> {
  return config.type === "wsl" ? connectWsl(id, config) : connectSsh(id, config);
}

// @unit host.create-lookup Build the lookup of the hosts a server can reach
// `local` is always there; a configured host is added by name. A name that is
// not here is a host the server cannot reach, which a workspace reports
// instead of falling back to this machine.
/** @public Exercised by the tests; the server builds the configured lookup instead. */
export function createHostLookup(configured: readonly Host[] = []): HostLookup {
  const byId = new Map<string, Host>();
  const local = createLocalHost();
  byId.set(local.id, local);
  for (const host of configured) {
    if (byId.has(host.id)) throw new Error(`two hosts are named ${host.id}`);
    byId.set(host.id, host);
  }
  return { get: async (id) => byId.get(id) ?? null };
}

interface ConfiguredHosts extends HostLookup {
  dispose(): void;
}

interface Connected {
  /** NOTE: What the host was configured as, so a changed entry is a new connection. */
  signature: string;
  connection: Promise<HelperConnection>;
}

// @unit host.create-configured-lookup Build the lookup of this machine and the hosts the config names
// A host on another machine is reached when something first asks for it, and
// stays connected. Callers that ask while it connects share the one attempt; a
// lost connection is dropped, so the next ask reconnects; an entry that was edited
// or removed in the config ends its connection. A host that cannot be reached
// rejects with the reason and is tried again on the next ask.
export function createConfiguredHostLookup(
  hosts: () => HostsConfig,
  connect: (id: string, config: HostConfig) => Promise<HelperConnection> = connectConfiguredHost,
): ConfiguredHosts {
  const local = createLocalHost();
  const open = new Map<string, Connected>();

  const close = (id: string): void => {
    const gone = open.get(id);
    open.delete(id);
    void gone?.connection.then((connection) => connection.dispose()).catch(() => undefined);
  };

  return {
    async get(id) {
      if (id === LOCAL_HOST_ID) return local;
      const config = hosts()[id];
      if (!config) {
        close(id);
        return null;
      }
      const signature = JSON.stringify(config);
      if (open.get(id)?.signature !== signature) close(id);
      let entry = open.get(id);
      if (!entry) {
        const attempt: Connected = { signature, connection: connect(id, config) };
        entry = attempt;
        open.set(id, attempt);
        const forget = (): void => {
          if (open.get(id) === attempt) open.delete(id);
        };
        attempt.connection.then((connection) => connection.closed.then(forget), forget);
      }
      return (await entry.connection).host;
    },
    dispose() {
      for (const id of [...open.keys()]) close(id);
    },
  };
}
