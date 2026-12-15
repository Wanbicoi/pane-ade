import { z } from "zod";
import { HOST_CACHE_DIR, LOCAL_HOST_ID } from "./host.ts";

/** A host's name: what a workspace's `host` says, so it stays one plain word. */
const hostName = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]*$/, "must start with a letter and use letters, digits, - and _");

const sshHostSchema = z
  .strictObject(
    {
      type: z.literal("ssh", { error: 'must be "ssh"' }).meta({
        description: "How the host is reached. `ssh` runs a helper on it over an SSH connection.",
      }),
      destination: z
        .string("must be a string")
        .min(1, "must not be empty")
        .regex(/^[^-]/, "must not start with -")
        .meta({
          description:
            "What you would give `ssh`: `user@host`, or a `Host` name from `~/.ssh/config` (which can carry the port, the key and a `ProxyJump`). `troy@localhost` runs as another user on this machine.",
        }),
      port: z
        .number("must be a number")
        .int("must be a whole number")
        .min(1, "must be at least 1")
        .max(65535, "must be at most 65535")
        .optional()
        .meta({ description: "The SSH port, when `destination` does not already say it." }),
      identityFile: z.string("must be a string").min(1, "must not be empty").optional().meta({
        description:
          "A private key file to log in with, when `~/.ssh/config` does not already name one. Logins never ask for a password or a passphrase: use a key without one, or an agent.",
      }),
      sshArgs: z.array(z.string("must be a string"), "must be a list of strings").default([]).meta({
        description:
          'More options for `ssh`, such as `["-J", "bastion"]` to reach the host through another machine.',
      }),
      helperPath: z
        .string("must be a string")
        .min(1, "must not be empty")
        .optional()
        .meta({
          description: `Where the helper program is on the host (a Windows host: a path with a drive, as \`C:\\tools\\pane-ade-host.exe\`). Without it pane-ade copies its own helper to \`~/${HOST_CACHE_DIR}/\` on the host and keeps it current. Set it when the host cannot run a program it was sent (a NixOS host installs the helper declaratively and names it here).`,
        }),
    },
    { error: "must be an object" },
  )
  .meta({ description: "One machine or user a workspace can run as." });

export const hostsConfigSchema = z.preprocess(
  (raw) => raw ?? {},
  z
    .record(hostName, sshHostSchema, { error: "must be an object of hosts by name" })
    .refine((hosts) => !Object.hasOwn(hosts, LOCAL_HOST_ID), {
      message: `${LOCAL_HOST_ID} is the built-in host and cannot be redefined`,
    })
    .meta({
      description:
        "The hosts a workspace can run on, by name. A workspace names one in its `host`; `local`, this server's own user, always exists and is not listed here.",
    }),
);

/**
 * NOTE: The `workspace.defaultHost` key: the host a new workspace runs on when none is named.
 * The server reads it to place a workspace and the client to order the host picker, so
 * both share this one definition.
 */
export const defaultHostSchema = z
  .string("must be a string")
  .min(1, "must not be empty")
  .default(LOCAL_HOST_ID)
  .meta({
    description:
      "The host a new workspace runs on when none is named: `local`, this server's own user, or a name from `hosts`. A workspace added with a host named (a command with `args.host`) uses that one.",
  });

export type HostsConfig = z.output<typeof hostsConfigSchema>;
export type SshHostConfig = HostsConfig[string];
