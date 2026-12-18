import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuCheckboxItemIndicator,
  DropdownMenuContent,
  DropdownMenuFilterProvider,
  DropdownMenuInput,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import { useState } from "react";
import type { Tag } from "../shared/index.ts";

interface TagPickerProps {
  tags: readonly Tag[];
  selected: readonly string[];
  onChange: (tagIds: readonly string[]) => void;
  /** Creates an empty tag (or finds the one with that name) and returns it. */
  onCreate: (name: string) => Promise<Tag>;
  /** Opens the menu upward: the composer sits at the bottom of the pane. */
  up?: boolean;
}

/** Chips for the chosen tags and one menu: type to filter, or to create a tag that is not there. */
export function TagPicker({ tags, selected, onChange, onCreate, up }: TagPickerProps) {
  const [query, setQuery] = useState("");
  const name = query.trim();
  const exists = tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...selected, id] : selected.filter((other) => other !== id));
  const create = async () => {
    const tag = await onCreate(name);
    setQuery("");
    if (!selected.includes(tag.id)) onChange([...selected, tag.id]);
  };
  return (
    <div data-pane-ade-slot="inbox-tag-picker">
      <DropdownMenuFilterProvider value={query} onValueChange={setQuery}>
        <DropdownMenu>
          <DropdownMenuTrigger data-pane-ade-slot="button">Tags</DropdownMenuTrigger>
          <DropdownMenuContent align="start" side={up ? "top" : "bottom"}>
            <DropdownMenuInput
              aria-label="Find or create tag"
              placeholder="Find or create tag…"
              onKeyDown={(event) => {
                if (event.key === "Enter" && name !== "" && !exists) void create();
              }}
            />
            <DropdownMenuList>
              {tags.map((tag) => (
                <DropdownMenuCheckboxItem
                  key={tag.id}
                  closeOnClick={false}
                  checked={selected.includes(tag.id)}
                  onCheckedChange={(on) => toggle(tag.id, on)}
                >
                  <DropdownMenuCheckboxItemIndicator>
                    <Icon name="check" />
                  </DropdownMenuCheckboxItemIndicator>
                  {tag.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuList>
            {name !== "" && !exists ? (
              <DropdownMenuItem closeOnClick={false} onClick={() => void create()}>
                <Icon name="plus" /> Create “{name}”
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </DropdownMenuFilterProvider>
      {/* After the menu button, so adding a tag never moves the button. */}
      {tags
        .filter((tag) => selected.includes(tag.id))
        .map((tag) => (
          <Badge key={tag.id}>
            {tag.name}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              data-inbox="chip-remove"
              aria-label={`Remove tag ${tag.name}`}
              onClick={() => toggle(tag.id, false)}
            >
              <Icon name="x" />
            </Button>
          </Badge>
        ))}
    </div>
  );
}
