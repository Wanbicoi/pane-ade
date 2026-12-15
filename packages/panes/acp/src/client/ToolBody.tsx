import type { ReactElement } from "react";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import type { ToolEntry } from "./activity.ts";
import { DiffView } from "./DiffView.tsx";
import { ToolImage } from "./ToolImage.tsx";

interface Props {
  tool: ToolEntry;
}

// @unit acp.tool-body Show what a tool call produced: its paths, text, images and diffs
// Text is markdown, and a diff is the line comparison.
export function ToolBody({ tool }: Props): ReactElement {
  // NOTE: Most titles already name the file ("Edit a.ts"); the paths line is for the ones that do not.
  const unnamed = tool.paths.filter((path) => !tool.title.includes(path));
  return (
    <>
      {tool.toolKind === "execute" && (
        // The row's one-line title is cut with an ellipsis; a command's title is the command itself.
        // The body wraps long lines; each line of a multi-line command is its own block.
        <div data-pane-ade-slot="acp-tool-body">
          {tool.title.split("\n").map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one title have no ids
            <div key={index}>{index === 0 ? `$ ${line}` : line}</div>
          ))}
        </div>
      )}
      {unnamed.length > 0 && <div data-pane-ade-slot="acp-tool-paths">{unnamed.join(" · ")}</div>}
      {tool.content.map((item, index) => {
        // NOTE: A tool call's content has no ids and only ever grows or is replaced whole.
        const position = `${item.type}:${index}`;
        if (item.type === "diff") {
          return (
            <DiffView
              key={position}
              path={item.path}
              oldText={item.oldText}
              newText={item.newText}
            />
          );
        }
        // The agent gets no terminal from the client, so a terminal item has nothing to show.
        if (item.type === "terminal") return null;
        if (item.type === "image") {
          return (
            <div key={position} data-pane-ade-slot="acp-tool-body">
              {/* @call acp.tool-image Show the raw image block */}
              <ToolImage image={item.image} label={tool.title} path={tool.paths[0]} />
            </div>
          );
        }
        return (
          <div key={position} data-pane-ade-slot="acp-tool-body">
            {/* @call acp.agent-markdown Render the tool's text with markdown */}
            <AgentMarkdown>{item.text}</AgentMarkdown>
          </div>
        );
      })}
    </>
  );
}
