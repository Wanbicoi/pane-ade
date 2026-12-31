import { describe, expect, test } from "bun:test";
import { hostsConfigSection, readHosts } from "./hosts.ts";

const troy = { type: "ssh", destination: "troy@localhost" };

describe("the hosts config section", () => {
  test("no section means no hosts besides local", () => {
    expect(readHosts(undefined)).toEqual({});
    expect(readHosts({})).toEqual({});
  });

  test("reads a host with its defaults filled in", () => {
    expect(readHosts({ hosts: { troy } })).toEqual({
      troy: { type: "ssh", destination: "troy@localhost", sshArgs: [] },
    });
  });

  test("reads every option of a host", () => {
    const full = {
      type: "ssh" as const,
      destination: "me@devbox",
      port: 2222,
      identityFile: "~/.ssh/devbox",
      sshArgs: ["-J", "bastion"],
      helperPath: "/opt/pane-ade/host",
    };
    expect(readHosts({ hosts: { devbox: full } }).devbox).toEqual(full);
  });

  test("refuses to redefine the built-in local host", () => {
    expect(hostsConfigSection.parse({ local: troy })).toBeNull();
    expect(hostsConfigSection.describe?.({ local: troy })).toContain("built-in host");
  });

  test("refuses a host name that is not one plain word", () => {
    expect(hostsConfigSection.parse({ "my host": troy })).toBeNull();
    expect(hostsConfigSection.parse({ "1st": troy })).toBeNull();
  });

  test("refuses a destination that ssh would read as an option", () => {
    const bad = { bad: { type: "ssh", destination: "-oProxyCommand=evil" } };
    expect(hostsConfigSection.parse(bad)).toBeNull();
    expect(hostsConfigSection.describe?.(bad)).toContain("must not start with -");
  });

  test("refuses a host without a destination, an unknown type and an unknown key", () => {
    expect(hostsConfigSection.parse({ a: { type: "ssh" } })).toBeNull();
    expect(hostsConfigSection.parse({ a: { type: "telnet", destination: "x" } })).toBeNull();
    expect(hostsConfigSection.parse({ a: { ...troy, password: "secret" } })).toBeNull();
    expect(hostsConfigSection.describe?.({ a: { ...troy, password: "secret" } })).toContain(
      'unknown key "password"',
    );
  });

  test("reads a WSL distro, and a user in it, as their own hosts", () => {
    const hosts = {
      "wsl-troy": { type: "wsl" as const, distro: "NixOS", user: "troy" },
      ubuntu: { type: "wsl" as const, distro: "Ubuntu" },
    };
    expect(readHosts({ hosts })).toEqual(hosts);
  });

  test("refuses a WSL host with an SSH option, a missing distro or an empty user", () => {
    expect(hostsConfigSection.parse({ a: { type: "wsl" } })).toBeNull();
    expect(hostsConfigSection.parse({ a: { type: "wsl", distro: "-x" } })).toBeNull();
    expect(hostsConfigSection.parse({ a: { type: "wsl", distro: "NixOS", user: "" } })).toBeNull();
    expect(
      hostsConfigSection.parse({ a: { type: "wsl", distro: "NixOS", destination: "x" } }),
    ).toBeNull();
  });

  test("refuses a port that is not one", () => {
    expect(hostsConfigSection.parse({ a: { ...troy, port: 0 } })).toBeNull();
    expect(hostsConfigSection.parse({ a: { ...troy, port: 70000 } })).toBeNull();
  });
});
