import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuFilterProvider,
  DropdownMenuInput,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpConfigOption } from "../shared/index.ts";

interface Props {
  options: readonly AcpConfigOption[];
  /** True while there is no session to change. */
  disabled: boolean;
  onPick(configId: string, value: string | boolean): void;
}

export function pickableOptions(options: readonly AcpConfigOption[]): AcpConfigOption[] {
  return options.filter((option) => option.type === "boolean" || option.values.length >= 2);
}

/** ACP's category is a UX hint; an unknown or missing one still gets a control. */
function categoryIcon(option: AcpConfigOption): string {
  switch (option.category) {
    case "mode":
      return "shield";
    case "model":
      return "sparkles";
    case "thought_level":
      return "brain";
    default:
      return "wrench";
  }
}

/** What the option holds now, as the user reads it. */
function currentLabel(option: AcpConfigOption): string {
  if (option.type === "boolean") return option.current ? "On" : "Off";
  return option.values.find((value) => value.value === option.current)?.name ?? option.current;
}

// @unit acp.config-option-picker Show the session options the agent offers and let the user choose
// One button per option, carrying its current value; the menu lists the values the agent named,
// in its order. ACP says categories are hints only, so an unknown one still gets a control.
export function ConfigOptionPicker({ options, disabled, onPick }: Props): ReactElement | null {
  const shown = pickableOptions(options);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((option) => {
        const current = currentLabel(option);
        const searchable =
          option.type === "select" &&
          (option.category === "model" || option.category === "model_config");
        const items =
          option.type === "boolean"
            ? [
                { value: true, name: "On" },
                { value: false, name: "Off" },
              ].map((choice) => (
                <DropdownMenuItem
                  key={choice.name}
                  aria-current={option.current === choice.value}
                  onClick={() => onPick(option.id, choice.value)}
                >
                  {option.current === choice.value ? <Icon name="check" /> : null} {choice.name}
                </DropdownMenuItem>
              ))
            : option.values.map((value) => (
                <DropdownMenuItem
                  key={value.value}
                  aria-current={value.value === option.current}
                  title={value.description}
                  onClick={() => onPick(option.id, value.value)}
                >
                  {value.value === option.current ? <Icon name="check" /> : null} {value.name}
                </DropdownMenuItem>
              ));
        const menu = (
          <DropdownMenu key={option.id}>
            <DropdownMenuTrigger
              data-pane-ade-slot="button"
              data-variant="ghost"
              data-size="xs"
              disabled={disabled}
              aria-label={`${option.name}: ${current}`}
              title={option.description}
            >
              <Icon name={categoryIcon(option)} /> {current}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {searchable ? (
                <>
                  <DropdownMenuInput
                    placeholder={`Search ${option.name}…`}
                    aria-label={`Search ${option.name}`}
                  />
                  <DropdownMenuList>{items}</DropdownMenuList>
                </>
              ) : (
                items
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
        return searchable ? (
          <DropdownMenuFilterProvider key={option.id}>{menu}</DropdownMenuFilterProvider>
        ) : (
          menu
        );
      })}
    </>
  );
}
