# README demo video

How the demo in `README.md` is made: [Hyperframes](https://hyperframes.heygen.com/) (HTML to deterministic MP4) composes captured screenshots with motion. The project is `docs/assets/demo/`, a 32 s, 1920x1080 film.

## Render

Needs Node.js 22+ and FFmpeg. On NixOS the bundled Chrome lacks libraries, so point it at the Playwright headless shell and expose the nix-ld libraries:

```sh
cd docs/assets/demo
export LD_LIBRARY_PATH="$NIX_LD_LIBRARY_PATH"
export PRODUCER_HEADLESS_SHELL_PATH=~/.cache/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell
npx hyperframes@0.10.46 check
npx hyperframes@0.10.46 render -o /tmp/demo.mp4
ffmpeg -i /tmp/demo.mp4 -vf "fps=8,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" ../demo.gif
```

The MP4 is not committed (gitignored); `docs/assets/demo.gif` (under 10 MB) is.

## Storyboard

| Time     | Scene                         | Caption                       |
| -------- | ----------------------------- | ----------------------------- |
| 0-4 s    | Logo, name, tagline           | "Your agentic dev environment" |
| 4-9 s    | Workspace of panes            | "Everything is a pane"        |
| 9-16 s   | Agent chat with a table reply | "Agents beside your code"     |
| 16-21 s  | Zoom into the layout          | "Arrange freely"              |
| 21-25 s  | Light to dark theme           | "Make it yours"               |
| 25-28 s  | Phone view                    | "On any screen"               |
| 28-32 s  | Install command, repo URL     |                               |

## Refresh the footage

Screenshots (`docs/assets/{layout,agent,themes,mobile}.png`, copied into `docs/assets/demo/assets/`) come from `bun run dev` with the example config, driven in a browser with a real monospace font (this WSL has none, so use Windows Edge over CDP). Mobile view: command `shell.toggleMobileView`. Themes: `bun run shots:themes`.
