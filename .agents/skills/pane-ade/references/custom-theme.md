# Writing a custom theme

Read this when the user asks for a theme, a pane's look, or a built-in theme looks wrong.

A theme is one CSS file. It paints the whole UI, so it is the only place colours and looks change.

## Where it goes

- Themes are listed under `ui.themes` in `<config>/config.json`: `{ "name", "css", "scheme" }`. `scheme` is `light` or `dark`. `ui.defaultLight` and `ui.defaultDark` pick the theme for each scheme.
- `css` is a path relative to the config folder (`./themes/my-theme.css`) or `built-in:<style>/<name>` for a theme pane-ade ships (`built-in:tui/rose-pine`). A built-in is read-only; copy it to write your own.
- A user pane's own look goes in its `css` (its `package.json`). That file joins every theme, so the pane looks right under any theme.

## Hooks

- Every part of the shell carries `data-pane-ade-slot="<name>"`. Style a slot, never a class name: `[data-pane-ade-slot="tab"] { ... }`.
- States use ARIA: `aria-current="true"` (current row, chip or pane), `aria-selected` (selected tab or tree row), `aria-expanded` and `aria-pressed` (the control that opens or toggles).
- Find a slot's name in the running UI with the browser's devtools: `[data-pane-ade-slot]`. The exported built-in themes also style every slot, so they double as the slot list.

## Variables

- Colours come from roles: `--pane-ade-color-bg`, `-surface`, `-raised`, `-fg`, `-fg-muted`, `-border`, `-accent`, `-accent-fg`, `-danger`, `-warning`, `-success`, `-info`, `-selection`, `-focus-ring`, `-shadow`.
- Hues for ANSI-like accents: `--pane-ade-hue-red`, `-yellow`, `-green`, `-cyan`, `-blue`, `-magenta`.
- Shape: `--pane-ade-radius`. Spacing: `--pane-ade-space`; every padding, margin and gap is a multiple of it.
- Read a token with a fallback: `var(--pane-ade-space, 4px)`.

## Steps

1. Run `pane-ade themes export <dir>`. Done when `<dir>/<style>/<palette>.css` exists for each built-in.
2. Copy the closest one into `<config>/themes/` and set its roles and hues. A theme that changes only roles and hues works under every style. Done when the file is saved.
3. Add a rule only where a role is not enough. Done when each added rule targets a slot.
4. Register it in `ui.themes` and select it with `ui.defaultLight` or `ui.defaultDark`. Done when `pane-ade ctl call doctor.report` lists the theme with `exists` and `active`.
5. Commit the config folder. Done when `git status` there is clean.

## Rules

- Keep `!important` out: the shell's structure layer uses it for hidden states, and a theme cannot override those.
- Use a role, not a fixed colour, wherever a role exists; a fixed colour ignores the palette.
