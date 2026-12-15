import { Menu } from "@base-ui/react/menu";
import type { ComponentProps, ReactElement } from "react";

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;

// @unit ui.menu Headless dropdown menu backed by Base UI
// No visual styles. Style via [data-pane-ade-slot="menu-popup"] and
// [data-pane-ade-slot="menu-item"] in custom CSS. Base UI data attributes
// (data-open, data-highlighted, data-disabled) are preserved.
export function DropdownMenuContent({
  align = "center",
  side = "bottom",
  style,
  ...props
}: ComponentProps<typeof Menu.Popup> & {
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
}): ReactElement {
  return (
    <Menu.Portal>
      <Menu.Positioner data-pane-ade-slot="menu-positioner" align={align} side={side}>
        <Menu.Popup
          data-pane-ade-slot="menu-popup"
          {...props}
          style={{
            ...style,
            maxHeight: "var(--available-height)",
            overflowY: "auto",
          }}
        />
      </Menu.Positioner>
    </Menu.Portal>
  );
}

export function DropdownMenuItem({ ...props }: ComponentProps<typeof Menu.Item>): ReactElement {
  return <Menu.Item data-pane-ade-slot="menu-item" {...props} />;
}

export function DropdownMenuSeparator({
  ...props
}: ComponentProps<typeof Menu.Separator>): ReactElement {
  return <Menu.Separator data-pane-ade-slot="menu-separator" {...props} />;
}

// @unit ui.menu-filter Searchable dropdown backed by Base UI's menu filtering
export const DropdownMenuFilterProvider = Menu.FilterProvider;

export function DropdownMenuInput({ ...props }: ComponentProps<typeof Menu.Input>): ReactElement {
  return <Menu.Input data-pane-ade-slot="input" {...props} />;
}

export function DropdownMenuList({ ...props }: ComponentProps<typeof Menu.List>): ReactElement {
  return <Menu.List data-pane-ade-slot="list" {...props} />;
}

// Base UI marks a checked item with `data-checked`; the theme shows it on the item's icon.
export function DropdownMenuCheckboxItem({
  ...props
}: ComponentProps<typeof Menu.CheckboxItem>): ReactElement {
  return <Menu.CheckboxItem data-pane-ade-slot="menu-item" {...props} />;
}

// Rendered only while its checkbox item is checked: the tick a checked item shows. Base UI draws
// no mark of its own, so the theme paints the child icon in `menu-item-indicator`.
export function DropdownMenuCheckboxItemIndicator({
  ...props
}: ComponentProps<typeof Menu.CheckboxItemIndicator>): ReactElement {
  return <Menu.CheckboxItemIndicator data-pane-ade-slot="menu-item-indicator" {...props} />;
}
