import {
  type ComponentProps,
  createElement,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useMemo,
} from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import type { FileTarget } from "../file-target.ts";
import { findLinksIn } from "../find-links.ts";
import { ColumnResizeHandle } from "../ui/column-resize-handle.tsx";
import { ResizableTable } from "../ui/resizable-table.tsx";
import { workbench } from "../workbench.ts";
import { markdownFileLinkPlacement } from "./file-link-placement.ts";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock.tsx";
import { MarkdownGuidedBlock } from "./MarkdownGuidedBlock.tsx";
import { MarkdownLink } from "./MarkdownLink.tsx";
import { MermaidDiagram } from "./MermaidDiagram.tsx";
import { classifyMarkdownLink, resolveImageSource } from "./paths.ts";
import { LINK_TAG, linkOf, rehypeLinks } from "./rehype-links.ts";
import { rehypeSections } from "./rehype-sections.ts";
import { rehypeSourceLines } from "./rehype-source-lines.ts";
import { remarkFrontmatterBlock } from "./remark-frontmatter-block.ts";
import { useLinkPatterns } from "./use-link-patterns.ts";

interface MarkdownProps {
  content: string;
  path: string | null;
  paneId?: string;
  /** The workspace whose host the markdown's files are on; a file image shows only with one. */
  workspaceId?: string | null;
  onFileLink?: (target: FileTarget) => void;
  /** Takes over a click on an http(s) link, which otherwise opens a web pane beside the markdown. */
  onExternalLink?: (href: string, event: MouseEvent) => void;
  /** Elements a caller renders its own way. Mermaid fences always use the shared diagram renderer. */
  components?: Components;
  /**
   * The pane type whose `links.patterns` turn matching text into links, so a ticket id or a path
   * written as plain text opens like it does in that pane's other views. Unset, no text links.
   */
  linkPane?: string;
}

// @unit ui.scroll-to-anchor Scroll to a heading anchor in the preview
function scrollToAnchor(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: "start" });
}

// @unit ui.markdown-open-file-link Open a file linked from rendered markdown beside it
// A caller that shows a failed open itself passes `onFileLink`. The placement is the
// `markdown.fileLinks.placement` the config names.
function openFileLink(target: FileTarget, from: { paneId?: string; path: string | null }): void {
  // @call ui.markdown-file-link-placement Read where a file link opens
  const placement = markdownFileLinkPlacement();
  // @call ui.open Open the linked file beside the markdown
  void workbench.open({
    target: { kind: "file", path: target.path, line: target.line, col: target.col },
    from: { paneId: from.paneId, path: from.path ?? undefined },
    placement,
  });
}

// @unit ui.markdown-guided-section Render a heading's section with its fold guide
function guidedSection(props: ComponentProps<"section">): ReactElement {
  // @call ui.markdown-guide-collapse Fold the section from its guide line
  return <MarkdownGuidedBlock as="section" {...props} />;
}

// @unit ui.markdown-guided-list Render a nested list with its fold guide
function guidedList(props: ComponentProps<"ul">): ReactElement {
  // @call ui.markdown-guide-collapse Fold the list from its guide line
  return <MarkdownGuidedBlock as="ul" {...props} />;
}

// @unit ui.markdown-guided-ordered-list Render a nested ordered list with its fold guide
function guidedOrderedList(props: ComponentProps<"ol">): ReactElement {
  // @call ui.markdown-guide-collapse Fold the list from its guide line
  return <MarkdownGuidedBlock as="ol" {...props} />;
}

function isMermaidCode(className: string | undefined): boolean {
  return className?.split(/\s+/).includes("language-mermaid") === true;
}

// @unit ui.markdown Render markdown as read-only GFM
// Raw HTML stays disabled; links and images are resolved against the
// markdown file's directory. Mermaid fences render as diagrams.
export function Markdown({
  content,
  path,
  paneId,
  workspaceId = null,
  onFileLink,
  onExternalLink,
  components: overrides,
  linkPane,
}: MarkdownProps): ReactElement {
  const linkPatterns = useLinkPatterns(linkPane !== undefined);
  const components = useMemo<Components>(() => {
    const defaults: Components = {
      a({ href, children }) {
        // @call ui.classify-markdown-link Tell anchor, external and file links apart
        const target = classifyMarkdownLink(path, href ?? "");
        if (target.kind === "anchor") {
          return (
            <a
              href={`#${target.id}`}
              onClick={(event) => {
                event.preventDefault();
                // @call ui.scroll-to-anchor Jump to the heading
                scrollToAnchor(target.id);
              }}
            >
              {children}
            </a>
          );
        }
        if (target.kind === "external") {
          return (
            <a
              href={target.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                event.preventDefault();
                if (onExternalLink) {
                  onExternalLink(target.href, event);
                  return;
                }
                // @call ui.open Open an external link
                void workbench.open({
                  target: { kind: "url", url: target.href },
                  from: { paneId },
                  placement: "split",
                });
              }}
            >
              {children}
            </a>
          );
        }
        if (target.kind === "file") {
          return (
            <button
              type="button"
              data-target-path={target.resolvable ? target.target.path : undefined}
              title={target.target.path}
              onClick={() => {
                if (!target.resolvable) return;
                // @call ui.markdown-open-file-link Open a linked file
                if (onFileLink) onFileLink(target.target);
                else openFileLink(target.target, { paneId, path });
              }}
            >
              {children}
            </button>
          );
        }
        return <span>{children}</span>;
      },
      img({ src, alt }) {
        // @call ui.resolve-image-source Show images relative to the file
        const resolved =
          typeof src === "string" ? resolveImageSource(path, src, workspaceId) : null;
        if (!resolved)
          return alt ? <span data-pane-ade-slot="markdown-image-missing">{alt}</span> : null;
        return (
          <img
            src={resolved}
            alt={alt ?? ""}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        );
      },
      input(props) {
        return <input {...props} disabled readOnly />;
      },
      table({ node: _node, ...props }) {
        // @call ui.resizable-table Drag a table column edge to resize it
        return <ResizableTable {...props} />;
      },
      section: guidedSection,
      ul: guidedList,
      ol: guidedOrderedList,
    };
    const CodeBlock = overrides?.pre ?? "pre";
    const HeaderCell = overrides?.th ?? "th";
    // Not in `Components`' keys: the element `rehypeLinks` makes is no HTML tag.
    const linkElement = {
      [LINK_TAG]({ node, children }: { node?: unknown; children?: ReactNode }): ReactElement {
        const link = linkOf(node);
        if (!link) return <span>{children}</span>;
        return (
          <MarkdownLink link={link} paneId={paneId} workspaceId={workspaceId}>
            {children}
          </MarkdownLink>
        );
      },
    };
    return {
      ...defaults,
      ...linkElement,
      ...overrides,
      // The column edge is a child of the header cell, so it joins a caller's own `th` too.
      th({ node, children, ...props }) {
        return typeof HeaderCell === "string" ? (
          createElement(HeaderCell, props, children, <ColumnResizeHandle key="edge" />)
        ) : (
          <HeaderCell {...props} node={node}>
            {children}
            <ColumnResizeHandle />
          </HeaderCell>
        );
      },
      pre({ children, node, ...props }) {
        const child = Array.isArray(children) ? children[0] : children;
        if (isValidElement<ComponentProps<"code">>(child) && isMermaidCode(child.props.className)) {
          // @call ui.mermaid-diagram Render a mermaid fence as a diagram
          return <MermaidDiagram code={String(child.props.children ?? "").replace(/\n$/, "")} />;
        }
        if (typeof CodeBlock !== "string") {
          return (
            <CodeBlock {...props} node={node}>
              {children}
            </CodeBlock>
          );
        }
        // @call ui.markdown-code-block Show the code with a copy button and a collapse toggle
        return <MarkdownCodeBlock {...props}>{children}</MarkdownCodeBlock>;
      },
    };
  }, [path, paneId, workspaceId, onFileLink, onExternalLink, overrides]);

  const rendered = useMemo(() => {
    type Plugins = NonNullable<Options["rehypePlugins"]>;
    // @call ui.markdown-links Turn pattern matches in text into links
    const linkPlugins: Plugins =
      linkPane === undefined
        ? []
        : [
            [
              rehypeLinks,
              // @call ui.find-links Find the links the configured patterns give this pane type
              { find: (text: string) => findLinksIn(text, linkPane, linkPatterns) },
            ],
          ];
    // @call ui.markdown-frontmatter Show the leading frontmatter as a YAML block
    const remarkPlugins: NonNullable<Options["remarkPlugins"]> = [
      remarkGfm,
      remarkFrontmatter,
      remarkFrontmatterBlock,
    ];
    const rehypePlugins: Plugins = [
      rehypeSlug,
      [rehypeHighlight, { ignoreMissing: true, plainText: ["mermaid"] }],
      ...linkPlugins,
      // @call ui.markdown-source-lines Mark each block with the source line it starts on
      rehypeSourceLines,
      // @call ui.markdown-sections Nest each heading's content in a section
      rehypeSections,
    ];
    return (
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={components}
        skipHtml
      >
        {content}
      </ReactMarkdown>
    );
  }, [content, components, linkPane, linkPatterns]);

  return <article data-pane-ade-slot="markdown-body">{rendered}</article>;
}
