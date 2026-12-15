import { FileIcon, FolderIcon } from "@react-symbols/icons/utils";

interface Props {
  name: string;
  directory: boolean;
}

/**
 * NOTE: Own module so the ~660 KB icon set loads on demand (`lazy` in
 * ExplorerPaneView) instead of weighing down the entry chunk.
 */
export function FileTypeIcon({ name, directory }: Props) {
  if (directory) return <FolderIcon data-pane-ade-slot="icon" folderName={name} />;
  return <FileIcon data-pane-ade-slot="icon" fileName={name} autoAssign />;
}
