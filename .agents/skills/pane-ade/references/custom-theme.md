# Writing a custom theme

Read this when the user asks for a theme, a pane's look, or a built-in theme looks wrong.

A theme is one CSS file. It paints the whole UI, so it is the only place colours and looks change.

## Where it goes

- Themes are listed under `ui.themes` in `<config>/config.json`: `{ "name", "css", "scheme" }`. `scheme` is `light` or `dark`. `ui.defaultLight` and `ui.defaultDark` pick the theme for each scheme.
- `css` is a path relative to the config folder (`./themes/my-theme.css`) or `built-in:<style>/<name>` for a theme pane-ade ships (`built-in:tui/rose-pine`). A built-in is read-only; copy it to write your own.
- A user pane's own look goes in its `css` (its `package.json`). That file joins every theme, so the pane looks right under any theme.

## Hooks

Run `pane-ade ref css-hooks` for the slots, states and variables of the installed version. It prints the index; `pane-ade ref css-hooks <page>` prints a page it links (`layout`, `panes/terminal`). The hooks can change between versions, so read them from the command, not from memory.

The colour roles and hues (`--pane-ade-color-*`, `--pane-ade-hue-*`) are a convention of the built-in themes: each declares them at its top and builds its rules on them.

## Steps

1. Run `pane-ade ref themes <dir>`. Done when `<dir>/<style>/<palette>.css` exists for each built-in.
2. Copy the closest one into `<config>/themes/` and set its roles and hues. A theme that changes only roles and hues works under every style. Done when the file is saved.
3. Add a rule only where a role is not enough. Done when each added rule targets a slot that `pane-ade ref css-hooks` lists.
4. Register it in `ui.themes` and select it with `ui.defaultLight` or `ui.defaultDark`. Done when `pane-ade ctl call doctor.report` lists the theme with `exists` and `active`.
5. Commit the config folder. Done when `git status` there is clean.

## Rules

- Keep `!important` out: the shell's structure layer uses it for hidden states, and a theme cannot override those.
- Use a role, not a fixed colour, wherever a role exists; a fixed colour ignores the palette.
