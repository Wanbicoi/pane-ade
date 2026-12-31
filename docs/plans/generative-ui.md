# Generative UI: cards in the agent chat

Status: built on branch `acp-ui-cards`, 2026-12-31. This records why the design was chosen;
current behavior is in services.md (./docs/architecture/services.md:61) and the generated
behavior tree.

## Goal

Let an agent in an `acp` chat answer with an interactive card (a verdict, stats, findings, a
chart, buttons for the user's next step) instead of only Markdown, drawn with pane-ade's own
controls and theme, for both live and loaded sessions.

A second idea, an agent that builds a whole pane through a tool, is kept for later (see
[Later](#later)).

## Research: the options compared

Read from each project's docs on 2026-12-31; vendor claims are marked as such.

| Project                   | What the model writes                                        | Who owns the look                                             | Fit for pane-ade                                    |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------- |
| OpenUI (Thesys, MIT)      | OpenUI Lang, a compact line-per-statement language, streamed | The app: components come from a library the app defines (Zod) | Chosen: catalog-constrained, checkable, React-ready |
| A2UI (Google, spec v1.0)  | JSON envelopes: a flat component list, data by JSON Pointer  | The app: v1.0 removed theme properties; catalogs restyle      | Good model, heavier wire; no gain over OpenUI here  |
| json-render (Vercel Labs) | A JSON spec from a catalog                                   | The app                                                       | Similar idea, less tooling for checking             |
| Vercel AI SDK             | Tool results the app renders with its own components         | The app                                                       | Ties UI to an app-side tool per card shape          |
| CopilotKit / AG-UI        | Events over the AG-UI protocol                               | The app                                                       | A transport; ACP already is ours                    |
| MCP Apps                  | Server-made HTML in a sandboxed iframe (`ui://`)             | The server                                                    | Breaks the one-theme rule                           |
| Thesys C1                 | Hosted OpenAI-compatible API                                 | Thesys's toolkit                                              | Hosted; not for a local tool                        |

OpenUI's vendor benchmark claims up to 67% fewer tokens than JSON. Its program fails closed:
an unknown component or a wrong prop is an error the parser names, so the server can send the
agent the fix before the user sees anything.

## Demo results

Tried in a throwaway setup before the plan:

- A program of catalog parts parsed with no errors; one naming an unknown part (`Stack`) came
  back as `unknown-component … Available components: …`, which is what the tool returns to the
  agent.
- The syntax reference `library.prompt()` makes for the catalog is about 6.1k characters; it
  rides in the tool's description, so the agent reads it only through the tool list.
- OpenUI's donut draws a thin band of the slice colours over neutral track wedges, which read
  as pale slices in a card, so the catalog's pie has no donut variant.
- OpenUI's own React components carry their own look. Only the charts were worth taking:
  `@openuidev/react-ui/Charts` with its chart stylesheet, whose `--openui-*` tokens the theme
  maps to `--pane-ade-*` in the chart's box, and the palette set to the six theme hues.
- A tool served over MCP reached Claude Code; Markdown stays the reply's body, and a card is
  its last block, not a replacement for Markdown.

## Design

- **Transport.** The card tool is an MCP server the session serves over its own ACP
  connection (MCP-over-ACP, the SDK's `McpOverAcpProvider` and `fromMcpServer`), so it runs on
  every host with no extra process. Only an agent advertising `mcpCapabilities.acp` gets it.
  ui-tool.ts (./packages/panes/acp/src/server/ui-tool.ts:1)
- **One catalog, two sides.** The props of every part live once in ui-catalog.ts
  (./packages/panes/acp/src/shared/ui-catalog.ts:1): the server checks programs and builds the
  syntax reference from it without React; the client gives each part a renderer on
  `@pane-ade/ui` in ui-library.tsx (./packages/panes/acp/src/client/ui-library.tsx:1).
- **Own parts only.** Every part is pane-ade's: OpenUI's own TabItem and AccordionItem hold only
  OpenUI's parts, so tabs and accordions are ours too. Steps reuse the plan entry's look,
  accordion lines the activity rows (DisclosureRow (./packages/panes/acp/src/client/DisclosureRow.tsx:1)),
  images AgentImage (./packages/panes/acp/src/client/AgentImage.tsx:22), which reads files only.
  With them the syntax reference is about 7.2k characters.
- **Rule.** Appended through ACP's `systemPrompt` (`append`), only when the agent offers it:
  end every review, status summary or decision with one card; Markdown works in its text, list
  items and callouts, and the text reply keeps to two short lines that do not repeat the card.
- **Transcript.** A `ui` entry is built from the tool call's input (Claude: `{ code }`; Codex:
  `{ arguments: { code } }`), so replays show cards; only a completed call is drawn.
  transcript.ts (./packages/panes/acp/src/server/transcript.ts:1)
- **Clicks.** A button's text, then a form's answers one per line under each field's label
  ("Reviewer: bob"), go as the user's next message.
  UiEntry.tsx (./packages/panes/acp/src/client/UiEntry.tsx:1)
- **Switch.** The pane config key `cards` (default on) and the header's Cards item, which
  writes it and starts the same session again.

## Later

- An agent that makes a pane: a tool that opens a pane from a program or a user-pane scaffold.
- Cards for Codex: codex-acp offers MCP over ACP only behind its verified bridge, so Codex
  chats get no card tool today.
