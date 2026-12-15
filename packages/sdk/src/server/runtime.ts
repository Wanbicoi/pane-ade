import type { Pane } from "@pane-ade/core";

export type PaneRuntimeStartOptions = Readonly<Record<string, unknown>>;

export interface PaneRuntimeStartResult<TInfo = unknown, TReplay = unknown> {
  info: TInfo;
  replay: TReplay | undefined;
  started: boolean;
}

export interface PaneRuntime<TInfo = unknown, TReplay = unknown> {
  readonly type: string;
  start?(
    pane: Pane,
    opts: PaneRuntimeStartOptions,
  ): Promise<PaneRuntimeStartResult<TInfo, TReplay> | undefined>;
  restart?(pane: Pane): Promise<TInfo | undefined>;
}
