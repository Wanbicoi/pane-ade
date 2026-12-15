import type { GitChangeStatus } from "../shared/index.ts";

export const STATUS_LETTER: Record<GitChangeStatus, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  untracked: "U",
  conflict: "C",
};
