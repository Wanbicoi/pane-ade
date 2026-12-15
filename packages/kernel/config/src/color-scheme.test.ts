import { describe, expect, test } from "bun:test";
import type { PaneAdeConfig } from "@pane-ade/core";
import { ConfigService } from "./index.ts";

function service(): ConfigService {
  const config = {
    keymap: { bindings: {} },
    sections: { ui: { themes: [], colorScheme: "system" } },
    configDir: "/tmp",
    configPath: null,
  } as unknown as PaneAdeConfig;
  return new ConfigService({ initial: config, reload: { load: () => config } });
}

const mode = (config: ConfigService) =>
  (config.snapshot().sections.ui as { colorScheme: string }).colorScheme;

describe("ConfigService color scheme override", () => {
  test("the config's colorScheme stands until a mode is chosen", () => {
    expect(mode(service())).toBe("system");
  });

  test("a chosen mode replaces it in the snapshot and notifies listeners", () => {
    const config = service();
    let notified = 0;
    config.onConfigChange(() => notified++);

    config.setColorScheme("dark");

    expect(mode(config)).toBe("dark");
    expect(notified).toBe(1);
  });

  test("choosing the same mode again is not a change", () => {
    const config = service();
    config.setColorScheme("dark");
    let notified = 0;
    config.onConfigChange(() => notified++);

    config.setColorScheme("dark");

    expect(notified).toBe(0);
  });

  test("clearing the override restores the config's colorScheme", () => {
    const config = service();
    config.setColorScheme("light");
    config.setColorScheme(null);
    expect(mode(config)).toBe("system");
  });
});
