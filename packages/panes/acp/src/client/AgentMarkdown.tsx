import { isAbsoluteWirePath, resolveWirePath } from "@pane-ade/sdk";
import {
  activateLink,
  type FileTarget,
  fileContentUrl,
  findLinks,
  isActivateGesture,
  Markdown,
  markdownFileLinkPlacement,
  parseFileLink,
  reportError,
  workbench,
} from "@pane-ade/ui";
import {
  Children,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
} from "react";
import { AgentImage } from "./AgentImage.tsx";
import { AgentImageButton } from "./AgentImageButton.tsx";
import { AgentLinkContext, type AgentLinkOrigin } from "./link-context.ts";
import { openAgentImage } from "./open-image.ts";

interface Props {
  children: string;
}

interface TextProps {
  children?: ReactNode;
}

interface ImageProps {
  src?: string;
  alt?: string;
}

/** A text the agent wrote as an absolute path to an image file, and nothing else. */
function imagePath(text: string): string | undefined {
  return /^(?:\/|[A-Za-z]:\/)\S.*\.(png|jpe?g|gif|webp)$/i.test(text) ? text : undefined;
}

function isViewerImagePath(path: string): boolean {
  return /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(path);
}

// @unit acp.markdown-file-link Resolve a file link from the chat workspace and open its viewer
async function openAgentFileLink(target: FileTarget, origin: AgentLinkOrigin): Promise<void> {
  const path = isAbsoluteWirePath(target.path)
    ? target.path
    : origin.workspaceRoot === undefined
      ? undefined
      : resolveWirePath(origin.workspaceRoot, target.path);
  if (path === undefined) return;
  // @call ui.markdown-file-link-placement Read where a file link opens; an image opens as a tab
  const placement = isViewerImagePath(path) ? "tab" : markdownFileLinkPlacement();
  // @call ui.open Open the linked file in its registered viewer
  try {
    await workbench.open({
      target: {
        kind: "file",
        path,
        ...(target.line !== undefined ? { line: target.line } : {}),
        ...(target.col !== undefined ? { col: target.col } : {}),
      },
      from: { paneId: origin.paneId, workspaceId: origin.workspaceId },
      placement,
    });
  } catch (error) {
    reportError(error, { source: "acp.markdown-file-link" });
  }
}

// @unit acp.markdown-image Show a markdown image inline, resolving relative paths from the workspace
function MarkdownImage({ src, alt }: ImageProps): ReactElement | null {
  const origin = useContext(AgentLinkContext);
  const workspaceRoot = origin?.workspaceRoot;
  if (typeof src !== "string")
    return alt ? <span data-pane-ade-slot="markdown-image-missing">{alt}</span> : null;

  if (src.startsWith("/api/")) {
    return (
      <img src={src} alt={alt ?? ""} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    );
  }

  const target = parseFileLink(src);
  if (target && origin !== undefined) {
    const base = isAbsoluteWirePath(target.path) ? "/" : workspaceRoot;
    const absolutePath = base === undefined ? undefined : resolveWirePath(base, target.path);
    if (absolutePath === undefined) {
      return alt ? <span data-pane-ade-slot="markdown-image-missing">{alt}</span> : null;
    }
    const image = imagePath(absolutePath);
    if (image) {
      const openViewer = (): void => {
        // @call acp.open-image Open the image file in its viewer
        openAgentImage(image, origin);
      };
      // @call acp.agent-image-button Show the preview as a button
      return (
        <AgentImageButton
          src={fileContentUrl(image, origin.workspaceId)}
          label={alt || image}
          onOpen={openViewer}
        />
      );
    }
    return (
      <img
        src={fileContentUrl(absolutePath, origin.workspaceId)}
        alt={alt ?? ""}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  }

  if (/^(https?:)?\/\//i.test(src)) {
    return (
      <img src={src} alt={alt ?? ""} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    );
  }
  return alt ? <span data-pane-ade-slot="markdown-image-missing">{alt}</span> : null;
}

function loneText(children: ReactNode): string | undefined {
  const [only, ...rest] = Children.toArray(children);
  if (rest.length > 0) return undefined;
  if (typeof only === "string") return only.trim();
  if (isValidElement<TextProps>(only) && typeof only.props.children === "string") {
    return only.props.children.trim();
  }
  return undefined;
}

// @unit acp.image-paragraph Show the image under a paragraph that is only the path of an image file
function paragraph({ children }: TextProps): ReactElement {
  const path = imagePath(loneText(children) ?? "");
  // @call acp.agent-image Show the file below the path
  const image = path === undefined ? null : <AgentImage path={path} alt="" />;
  return (
    <>
      <p>{children}</p>
      {image}
    </>
  );
}

// Only what differs from the shared renderer; the links in the text come from `linkPane`.
const components = {
  img: MarkdownImage,
  p: paragraph,
};

// @unit acp.agent-external-link Run the link pattern that matches a markdown link's address
// Like every agent link it needs Ctrl/Cmd; a plain click keeps selecting. With no
// pattern for the address, or outside a pane, nothing opens.
function useExternalLink(): (href: string, event: MouseEvent) => void {
  const origin = useContext(AgentLinkContext);
  // NOTE: Stable: Markdown rebuilds its components, and so its whole tree, when this changes.
  return useCallback(
    (href, event) => {
      // @call ui.is-activate-gesture Require the link modifier
      if (origin === undefined || !isActivateGesture(event)) return;
      // @call ui.find-links-configured Find the pattern for the address
      const link = findLinks(href, "acp").find(
        (found) => found.from === 0 && found.to === href.length,
      );
      // @call ui.activate-link Run its command
      if (link)
        activateLink(link, { sourcePaneId: origin.paneId, workspaceId: origin.workspaceId });
    },
    [origin],
  );
}

// @unit acp.agent-markdown Render text the agent wrote as markdown
// Links and images work as in any markdown view. On top of that, a span any link
// pattern that lists the acp pane matches becomes a link, and a paragraph that is
// only the path of an image file shows the image.
export function AgentMarkdown({ children }: Props): ReactElement {
  const origin = useContext(AgentLinkContext);
  // @call acp.agent-external-link Open a markdown link through the link patterns
  const onExternalLink = useExternalLink();
  const onFileLink = useCallback(
    (target: FileTarget) => {
      if (origin !== undefined) openAgentFileLink(target, origin);
    },
    [origin],
  );
  // @call ui.markdown Render the text with the acp overrides
  // @call acp.image-paragraph Show the image a path paragraph names
  // @call acp.markdown-image Show an inline markdown image with a way to open it
  // @call acp.markdown-file-link Resolve and open a file link from the workspace
  return (
    <Markdown
      content={children}
      path={origin?.workspaceRoot ?? null}
      paneId={origin?.paneId}
      workspaceId={origin?.workspaceId ?? null}
      onFileLink={origin === undefined ? undefined : onFileLink}
      onExternalLink={onExternalLink}
      components={components}
      linkPane="acp"
    />
  );
}
