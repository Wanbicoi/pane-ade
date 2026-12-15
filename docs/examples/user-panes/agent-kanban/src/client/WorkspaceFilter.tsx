import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuCheckboxItemIndicator,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import type { ReactElement } from "react";

export interface WorkspaceFilterProps {
  readonly workspaces: readonly { readonly id: string; readonly name: string }[];
  /** The ticked workspace ids, all of them in `workspaces`; none ticked shows every card. */
  readonly chosen: ReadonlySet<string>;
  readonly onChange: (chosen: ReadonlySet<string>) => void;
}

/** A menu of checkboxes, one per workspace: ticking several shows the cards of all of them. */
export function WorkspaceFilter({
  workspaces,
  chosen,
  onChange,
}: WorkspaceFilterProps): ReactElement {
  const names = workspaces.filter((workspace) => chosen.has(workspace.id)).map((w) => w.name);
  const label = names.length === 0 ? "All workspaces" : names.join(", ");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="xs" aria-label="Filter cards by workspace" />}
      >
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {workspaces.map((workspace) => (
          <DropdownMenuCheckboxItem
            key={workspace.id}
            checked={chosen.has(workspace.id)}
            // Ticking one workspace keeps the menu open for the next.
            closeOnClick={false}
            onCheckedChange={(checked) => {
              const next = new Set(chosen);
              if (checked) next.add(workspace.id);
              else next.delete(workspace.id);
              onChange(next);
            }}
          >
            <DropdownMenuCheckboxItemIndicator>
              <Icon name="check" />
            </DropdownMenuCheckboxItemIndicator>
            {workspace.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
