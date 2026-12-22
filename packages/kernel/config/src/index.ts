import { join, posix } from "node:path";
import { type ColorSchemeMode, errorMessage, type PaneAdeConfig } from "@pane-ade/core";
import { type ConfigLayer, localConfigPath, WORKSPACE_CONFIG_FILES } from "@pane-ade/core/config";
import { createLogger } from "@pane-ade/core/logger";
import type { ConfigPush } from "@pane-ade/protocol";
import { hasCustomCss, themePaths } from "./custom-css.ts";
import { watchLiveFile } from "./watch-file.ts";
import {
  type ScheduleReread,
  scheduleWithTimer,
  WorkspaceConfigFollow,
  type WorkspaceConfigTarget,
  type WorkspaceRead,
} from "./workspace-config.ts";

export { BUNDLED_THEMES } from "./bundled-themes.gen.ts";
export { readCustomCss, themeReport } from "./custom-css.ts";
export { writeStarterConfig } from "./starter.ts";

const log = createLogger("config");

/*
 * NOTE: Injected by the composition root. Reloading needs the composed pane
 * config sections, which live in the composition root; the domain never imports it.
 */
interface ConfigReloader {
  load(options?: { path?: string; workspaceLayers?: readonly ConfigLayer[] }): PaneAdeConfig;
}

interface ConfigServiceOptions {
  initial: PaneAdeConfig;
  reload: ConfigReloader;
  /** How a workspace config edit is debounced; tests inject their own. */
  scheduleReread?: ScheduleReread;
}

/** How the last load of the config files went: when, and the error that kept the old config. */
interface ConfigStatus {
  /** ISO time of the load the running config came from, or of the last failed attempt. */
  readonly checkedAt: string;
  /** Why the last reload was ignored, or null when the running config is the latest on disk. */
  readonly error: string | null;
}

/** One workspace config file: where it is, whether its layer is in the running config, and the read error if any. */
export interface WorkspaceFileState {
  readonly path: string;
  readonly loaded: boolean;
  readonly error: string | null;
}

function loadResult(error: string | null): ConfigStatus {
  return { checkedAt: new Date().toISOString(), error };
}

export class ConfigService {
  private config: PaneAdeConfig;
  private loadStatus: ConfigStatus = loadResult(null);
  private customCss: boolean;
  private colorSchemeOverride: ColorSchemeMode | null = null;
  private readonly configListeners = new Set<() => void>();
  private readonly customCssListeners = new Set<(present: boolean) => void>();
  private stopConfigWatch: (() => void) | null = null;
  private stopCssWatch: (() => void) | null = null;
  private workspace: WorkspaceConfigFollow | undefined;
  private workspaceTarget: WorkspaceConfigTarget | undefined;
  private workspaceRead: WorkspaceRead = { layers: [], error: undefined };

  constructor(private readonly options: ConfigServiceOptions) {
    this.config = options.initial;
    this.customCss = hasCustomCss(this.config);
  }

  // @unit config.current Read the live effective config
  current(): PaneAdeConfig {
    return this.config;
  }

  // @unit config.status Say whether the last config load took effect
  // A bad edit is ignored and the previous config keeps running, so the error
  // stays here until a later reload succeeds.
  status(): ConfigStatus {
    return this.loadStatus;
  }

  // @unit config.workspace-files Name the active workspace's config files and say which of them loaded
  // No active workspace, no files. A read error applies to every file of that workspace.
  workspaceFiles(): WorkspaceFileState[] {
    if (!this.workspaceTarget) return [];
    const { root } = this.workspaceTarget;
    const { layers, error } = this.workspaceRead;
    return WORKSPACE_CONFIG_FILES.map((name) => {
      const path = posix.join(root, name);
      return {
        path,
        loaded: layers.some((layer) => layer.source === path),
        error: error ?? null,
      };
    });
  }

  // @unit config.snapshot Build the config push payload
  snapshot(): ConfigPush {
    const ui = this.config.sections.ui;
    return {
      keymap: this.config.keymap,
      sections:
        this.colorSchemeOverride !== null && typeof ui === "object" && ui !== null
          ? { ...this.config.sections, ui: { ...ui, colorScheme: this.colorSchemeOverride } }
          : this.config.sections,
      customCss: this.customCss,
    };
  }

  // @unit config.set-color-scheme Override ui.colorScheme with the user's chosen mode
  // The override outlives config reloads; the caller persists it. A change is
  // pushed like a reload, so every client follows.
  setColorScheme(mode: ColorSchemeMode | null): void {
    if (mode === this.colorSchemeOverride) return;
    this.colorSchemeOverride = mode;
    for (const listener of this.configListeners) listener();
  }

  // @unit config.on-change Subscribe to live config reloads
  onConfigChange(listener: () => void): () => void {
    this.configListeners.add(listener);
    return () => this.configListeners.delete(listener);
  }

  // @unit config.on-custom-css-change Subscribe to custom CSS presence changes
  onCustomCssChange(listener: (present: boolean) => void): () => void {
    this.customCssListeners.add(listener);
    return () => this.customCssListeners.delete(listener);
  }

  // @unit config.start Start the pane-ade.json, local config and custom CSS watchers
  start(): void {
    if (this.stopConfigWatch) return;
    this.armCustomCssWatch();
    this.stopConfigWatch = this.armConfigWatch();
  }

  // @unit config.set-workspace Layer the active workspace's config over the global config
  // Follows `pane-ade.json` and `pane-ade.local.json` in the workspace root and reloads on
  // each read. Undefined (no active workspace) drops the layer. A file that cannot be read
  // or sets a global key is logged, and the global config runs.
  async setWorkspace(target: WorkspaceConfigTarget | undefined): Promise<void> {
    this.workspace?.end();
    this.workspace = undefined;
    this.workspaceTarget = target;
    if (!target) {
      this.applyWorkspaceRead({ layers: [], error: undefined });
      return;
    }
    const follow = new WorkspaceConfigFollow(
      target,
      (read) => this.applyWorkspaceRead(read),
      this.options.scheduleReread ?? scheduleWithTimer,
    );
    this.workspace = follow;
    // @call config.follow-workspace Follow the workspace's config files
    await follow.start();
  }

  // @unit config.dispose Stop watchers and drop listeners
  dispose(): void {
    this.workspace?.end();
    this.workspace = undefined;
    this.stopConfigWatch?.();
    this.stopCssWatch?.();
    this.stopConfigWatch = null;
    this.stopCssWatch = null;
    this.configListeners.clear();
    this.customCssListeners.clear();
  }

  private watchPath(): string {
    return this.config.configPath ?? join(this.config.configDir, "pane-ade.json");
  }

  // NOTE: Both files feed one effective config, so a change to either reloads it.
  private armConfigWatch(): () => void {
    const stops = [this.watchPath(), localConfigPath(this.config.configDir)].map((path) => {
      try {
        return watchLiveFile(path, () => this.reload());
      } catch {
        return () => {};
      }
    });
    return () => {
      for (const stop of stops) stop();
    };
  }

  // @unit config.apply-workspace-read Reload with a fresh read of the workspace config
  private applyWorkspaceRead(read: WorkspaceRead): void {
    this.workspaceRead = read;
    if (read.error !== undefined) log.warn(`ignoring the workspace config: ${read.error}`);
    this.reload();
  }

  // A workspace config that does not validate is dropped, not the global one: the
  // workspace runs with the global config until its file is fixed.
  private load(): { config: PaneAdeConfig; workspaceError: string | undefined } {
    const path = this.config.configPath ?? undefined;
    const { layers, error } = this.workspaceRead;
    if (layers.length === 0)
      return { config: this.options.reload.load({ path }), workspaceError: error };
    try {
      return {
        config: this.options.reload.load({ path, workspaceLayers: layers }),
        workspaceError: error,
      };
    } catch (layerError) {
      const config = this.options.reload.load({ path });
      log.warn(`ignoring the workspace config: ${errorMessage(layerError)}`);
      return { config, workspaceError: errorMessage(layerError) };
    }
  }

  private reload(): void {
    let fresh: PaneAdeConfig;
    try {
      const loaded = this.load();
      fresh = loaded.config;
      this.loadStatus = loadResult(loaded.workspaceError ?? null);
    } catch (error) {
      log.warn(`ignoring invalid pane-ade.json: ${errorMessage(error)}`);
      this.loadStatus = loadResult(errorMessage(error));
      return;
    }
    // NOTE: Port, host, and database are pinned for the life of the process; only
    // the live parts reload.
    const previousCssPaths = themePaths(this.config).join("\n");
    this.config.keymap = fresh.keymap;
    this.config.sections = fresh.sections;
    this.config.configDir = fresh.configDir;
    this.config.configPath = fresh.configPath;
    this.customCss = hasCustomCss(this.config);
    if (themePaths(this.config).join("\n") !== previousCssPaths) {
      this.stopCssWatch?.();
      this.armCustomCssWatch();
    }
    for (const listener of this.configListeners) listener();
  }

  private armCustomCssWatch(): void {
    const stops: (() => void)[] = [];
    for (const path of new Set(themePaths(this.config))) {
      try {
        stops.push(
          watchLiveFile(path, () => {
            this.customCss = hasCustomCss(this.config);
            for (const listener of this.customCssListeners) listener(this.customCss);
          }),
        );
      } catch {
        // NOTE: An unwatchable theme file just does not live-reload.
      }
    }
    this.stopCssWatch =
      stops.length > 0
        ? () => {
            for (const stop of stops) stop();
          }
        : null;
  }
}
