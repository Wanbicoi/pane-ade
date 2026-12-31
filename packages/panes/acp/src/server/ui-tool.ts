import {
  fromMcpServer,
  type McpServerAdapter,
} from "@agentclientprotocol/sdk/experimental/mcp-server";
import { McpServer } from "@modelcontextprotocol/server";
import { createParser } from "@openuidev/lang-core";
import { z } from "zod";
import { UI_PARTS, UI_ROOT, UI_SERVER, UI_TOOL, uiCatalog } from "../shared/ui-catalog.ts";

/** What the session appends to the agent's system prompt when cards are on. */
export const UI_RULE =
  `This chat renders UI. End every review, status summary or decision with exactly one ${UI_TOOL} call ` +
  "(verdict, findings, buttons for the user's next step). Markdown (code, file paths, links) works in Text, " +
  "list items and callout details. Do not repeat the card's content in your text reply: at most two short lines.";

const parser = createParser(uiCatalog.toJSONSchema(), UI_ROOT);

// @unit acp.ui-check Check a card's program against the catalog, and name what to fix
// The parser renders what it can, so its errors are the whole verdict: a part the catalog lacks,
// a wrong argument, a missing root. An empty list means the card can be shown as written.
export function checkUiProgram(code: string): string[] {
  const result = parser.parse(code);
  const errors = [
    ...result.meta.errors.map((error) => `${error.code}: ${error.message}`),
    ...imageErrors(result.root),
  ];
  return result.root === null
    ? ["no-root: the program has no `root = Card(...)`", ...errors]
    : errors;
}

const imageProps = UI_PARTS.Image.props;

/**
 * The parser checks types but not the patterns of strings, so each Image's props are checked
 * here: its path must name a file, never a URL.
 */
function imageErrors(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(imageErrors);
  if (typeof node !== "object" || node === null) return [];
  const own =
    "typeName" in node && node.typeName === "Image" && "props" in node
      ? (imageProps
          .safeParse(node.props)
          .error?.issues.map((issue) => `invalid-image: ${issue.message}`) ?? [])
      : [];
  return [...own, ...Object.values(node).flatMap(imageErrors)];
}

const reference = uiCatalog.prompt({ preamble: "" });

// @unit acp.ui-tool Serve show_ui to the agent over the chat's own ACP connection
// The tool only checks: a program that passes is shown by the transcript from the call itself, so
// a replayed session shows its cards again with no state kept here. A program that fails goes back
// to the agent as a tool error listing what to fix, and the agent calls again.
export function uiToolServer(): McpServerAdapter {
  return fromMcpServer(() => {
    const server = new McpServer({ name: UI_SERVER, version: "1.0.0" });
    server.registerTool(
      UI_TOOL,
      {
        description: `Show an interactive card in the user's chat, written in OpenUI Lang with only these parts.\n\n${reference}`,
        inputSchema: z.object({
          code: z.string().describe("The OpenUI Lang program; its root is `root = Card(...)`"),
        }),
      },
      ({ code }) => {
        // @call acp.ui-check Check the program
        const errors = checkUiProgram(code);
        return errors.length > 0
          ? {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Not shown. Fix these and call ${UI_TOOL} again:\n${errors.join("\n")}`,
                },
              ],
            }
          : {
              content: [
                {
                  type: "text",
                  text: "Shown to the user. Their clicks arrive as their next message.",
                },
              ],
            };
      },
    );
    return server;
  });
}
