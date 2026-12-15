import type { CommandMeta, CommandValidator } from "@pane-ade/core/commands";
import { PaneAdeError } from "@pane-ade/core/errors";

export const workspaceCommands: readonly CommandMeta[] = [
  {
    id: "workspace.add",
    title: "Add workspace",
    group: "workspace",
    keywords: ["new", "open", "folder", "project", "path"],
  },
  {
    id: "workspace.rename",
    title: "Rename workspace",
    group: "workspace",
    keywords: ["name", "title", "label"],
  },
  {
    id: "workspace.setIcon",
    title: "Set workspace icon",
    group: "workspace",
    keywords: ["icon", "bar", "glyph", "symbol"],
  },
  {
    id: "workspace.next",
    title: "Next workspace",
    group: "workspace",
    keywords: ["switch"],
  },
  {
    id: "workspace.prev",
    title: "Previous workspace",
    group: "workspace",
    keywords: ["switch"],
  },
  {
    id: "workspace.activateSlot",
    title: "Activate workspace by slot",
    group: "workspace",
    keywords: ["switch", "number"],
  },
];

// TODO: what does this command validator do? do we need this?
export const workspaceCommandValidators: Record<string, CommandValidator> = {
  "workspace.activateSlot": (_id, args) => {
    const index = args?.index;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 1 || index > 9) {
      throw new PaneAdeError('workspace.activateSlot requires args: { "index": 1-9 }');
    }
  },
};
