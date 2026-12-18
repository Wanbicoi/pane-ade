import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuCheckboxItemIndicator,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Icon,
  Input,
  Toggle,
} from "@pane-ade/ui";
import type { Tag } from "../shared/index.ts";

/** What the list shows: text, tags (an entry must carry all of them) and archived or not. */
export interface Filter {
  readonly query: string;
  readonly tagIds: readonly string[];
  readonly archived: boolean;
}

export const NO_FILTER: Filter = { query: "", tagIds: [], archived: false };

interface FilterBarProps {
  filter: Filter;
  tags: readonly Tag[];
  archivedCount: number;
  onChange: (filter: Filter) => void;
}

export function FilterBar({ filter, tags, archivedCount, onChange }: FilterBarProps) {
  const toggleTag = (id: string, on: boolean) =>
    onChange({
      ...filter,
      tagIds: on ? [...filter.tagIds, id] : filter.tagIds.filter((other) => other !== id),
    });
  const active = filter.query !== "" || filter.tagIds.length > 0;
  return (
    <search data-pane-ade-slot="inbox-filter">
      <Input
        type="search"
        aria-label="Search entries"
        placeholder="Search…"
        value={filter.query}
        onChange={(event) => onChange({ ...filter, query: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange({ ...filter, query: "" });
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger data-pane-ade-slot="button" data-inbox="tag-filter">
          Tags{filter.tagIds.length > 0 ? ` (${filter.tagIds.length})` : ""}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {tags.map((tag) => (
            <DropdownMenuCheckboxItem
              key={tag.id}
              closeOnClick={false}
              checked={filter.tagIds.includes(tag.id)}
              onCheckedChange={(on) => toggleTag(tag.id, on)}
            >
              <DropdownMenuCheckboxItemIndicator>
                <Icon name="check" />
              </DropdownMenuCheckboxItemIndicator>
              {tag.name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Toggle
        pressed={filter.archived}
        onPressedChange={(archived) => onChange({ ...filter, archived })}
        title="Show archived entries"
      >
        Archived ({archivedCount})
      </Toggle>
      {active ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => onChange({ ...filter, query: "", tagIds: [] })}
        >
          Clear
        </Button>
      ) : null}
    </search>
  );
}
