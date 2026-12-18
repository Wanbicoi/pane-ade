# README demo video

How the demo in `README.md` is made: [Hyperframes](https://hyperframes.heygen.com/) (HTML to deterministic MP4) composes captured screenshots with motion. The project is `docs/assets/demo/`, a 28.5 s, 1920x1080 film.

## Render

Needs Node.js 22+ and FFmpeg. On NixOS the bundled Chrome lacks libraries, so point it at the Playwright headless shell and expose the nix-ld libraries:

```sh
cd docs/assets/demo
export LD_LIBRARY_PATH="$NIX_LD_LIBRARY_PATH"
export PRODUCER_HEADLESS_SHELL_PATH=~/.cache/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell
npx hyperframes@0.10.46 check
npx hyperframes@0.10.46 render -o /tmp/demo.mp4
ffmpeg -i /tmp/demo.mp4 -vf "fps=10,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" ../demo.gif
```

The MP4 is not committed (gitignored); `docs/assets/demo.gif` (under 10 MB) is.

## Storyboard

| Time        | Scene                                                                                                              | Caption                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| 0-2.5 s     | Logo snaps in, name, tagline                                                                                       | "Your agentic dev environment" |
| 2.5-7.5 s   | Six panes fly in one by one, then a slow push-in                                                                   | "Everything is a pane"         |
| 7.5-13 s    | `npx skills add Wanbicoi/pane-ade --skill pane-ade` types in; `/pane-ade` prompt and what the skill teaches        | "Teach your agent /pane-ade"   |
| 13-18 s     | Split screen: a CSS file scrolls (7,087 lines) while the app flashes six TUI themes, then the one config line      | "One CSS file. One theme."     |
| 18-23 s     | `pane-ade new todo` and its real scaffold tree, `--slot explorer`; todo, agent kanban and inbox panes on the right | "Build your own pane"          |
| 23-25.5 s   | Phone slides up                                                                                                    | "On any screen"                |
| 25.5-28.5 s | `$ npx pane-ade@beta` types in, repo URL                                                                           |                                |

Look: flat cream paper with a one-cell grid, JetBrains Mono, square cards with hard offset shadows, rose and pine accents from rose-pine-dawn. A rose progress bar runs along the bottom. The pane reveals clip `layout.png` into six regions (`#p_ws`, `#p_ag`, `#p_ed`, `#p_ch`, `#p_tm`, `#p_ex`); redo those regions if the layout changes. Theme shots are `docs/assets/demo/assets/themes/*.png`, taken with `bun run shots:themes --all` with the terminal pane closed (xterm keeps its own colours).

## Refresh the footage

Screenshots (`docs/assets/{layout,agent,themes,mobile}.png`, copied into `docs/assets/demo/assets/`) come from `bun run dev` with the example config, driven in a browser with a real monospace font (this WSL has none, so use Windows Edge over CDP). Mobile view: command `shell.toggleMobileView`. Themes: `bun run shots:themes`.
