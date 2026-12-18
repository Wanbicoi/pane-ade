# README demo video

Plan, not current behavior. A ~30 s demo for `README.md`, made with [Hyperframes](https://hyperframes.heygen.com/) (HTML to deterministic MP4).

## Tooling

- Needs Node.js 22+ and FFmpeg; Puppeteer brings Chromium.
- `npx hyperframes dev` previews; `npx hyperframes render -o demo.mp4` renders. Docs list MP4, MOV, WebM, GIF and PNG-sequence output.
- Keep the Hyperframes project in `docs/assets/demo/` (HTML + captured screenshots/clips). Do not commit the rendered MP4.

## Approach

Hyperframes renders HTML, not a live browser. So: capture real UI clips or screenshots first (the `ui` skill, example config, both themes), then compose them in HTML with titles, zooms and cuts.

## Storyboard

| Time | Scene | Caption |
| --- | --- | --- |
| 0-3 s | Logo, tagline | "Your agentic dev environment" |
| 3-8 s | Empty workspace, terminal + editor open | "Everything is a pane" |
| 8-16 s | Ask the agent; it edits; diff review | "Agents beside your code" |
| 16-21 s | Split, tab, float | "Arrange freely" |
| 21-25 s | Switch theme, light to dark | "Make it yours" |
| 25-28 s | Phone view | "On any screen" |
| 28-30 s | End card: install command, repo URL | |

## Delivery

- MP4: attach in a GitHub issue or PR comment, paste the asset URL on its own line in `README.md`.
- GIF fallback (under 10 MB, 800 px wide) at `docs/assets/demo.gif`, committed.

## Open

- Verify the Hyperframes composition API and licence (sources disagree; one lists Apache-2.0).
- Clips need a real chat history: every entry type, both themes, wide and narrow.
