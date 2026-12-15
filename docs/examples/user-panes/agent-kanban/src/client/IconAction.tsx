import { Button } from "@pane-ade/ui";
import type { ReactNode } from "react";

interface IconActionProps {
  /** The accessible name; the glyph alone says nothing to a screen reader. */
  label: string;
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  pressed?: boolean;
}

/** A small ghost icon button, the one control the headers, cards and notes share. */
export function IconAction({ label, children, onPress, disabled, pressed }: IconActionProps) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </Button>
  );
}
