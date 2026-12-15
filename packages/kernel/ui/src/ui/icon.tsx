import type { ComponentProps, ReactElement } from "react";

interface IconProps extends ComponentProps<"span"> {
  name: string;
}

// @unit ui.icon Headless icon
// Renders an empty span carrying the icon's name in data-icon. The
// glyph comes only from custom CSS, which maps each name to a mask image;
// a name the theme does not define paints a plain square.
export function Icon({ name, ...props }: IconProps): ReactElement {
  // NOTE: A glyph is decorative unless the caller labels it (a status icon does).
  const labelled = props["aria-label"] !== undefined || props["aria-labelledby"] !== undefined;
  return (
    <span
      data-pane-ade-slot="icon"
      data-icon={name}
      {...props}
      aria-hidden={labelled ? undefined : true}
    />
  );
}
