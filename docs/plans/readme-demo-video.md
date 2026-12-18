# README demo video

How the demo in `README.md` is made: [Hyperframes](https://hyperframes.heygen.com/) (HTML to deterministic MP4) composes captured screenshots with motion. The project is `docs/assets/demo/`, a 24 s, 1920x1080 film.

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

| Time      | Scene                                            | Caption                        |
| --------- | ------------------------------------------------ | ------------------------------ |
| 0-2.5 s   | Logo snaps in, name, tagline                     | "Your agentic dev environment" |
| 2.5-8.5 s | Six panes fly in one by one, then a slow push-in | "Everything is a pane"         |
| 8.5-15 s  | Agent chat: zoom to the prompt, then the table   | "Ask your agent"               |
| 15-18.5 s | Wipe from the light theme to the dark one        | "Light. Dark. Yours."          |
| 18.5-21 s | Phone slides up                                  | "On any screen"                |
| 21-24 s   | `npx pane-ade@beta` types in, repo URL           |                                |

A cyan progress bar runs along the bottom for the whole film. The composition is generated from stills, so the pane reveals clip `layout.png` into six regions (`#p_ws`, `#p_ag`, `#p_ed`, `#p_ch`, `#p_tm`, `#p_ex`); redo those regions if the layout changes.

## Refresh the footage

Screenshots (`docs/assets/{layout,agent,themes,mobile}.png`, copied into `docs/assets/demo/assets/`) come from `bun run dev` with the example config, driven in a browser with a real monospace font (this WSL has none, so use Windows Edge over CDP). Mobile view: command `shell.toggleMobileView`. Themes: `bun run shots:themes`.
