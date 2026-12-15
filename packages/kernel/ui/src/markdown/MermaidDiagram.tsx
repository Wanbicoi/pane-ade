// biome-ignore-all lint/security/noDangerouslySetInnerHtml: Mermaid renders its own SVG with securityLevel strict.

import { newId } from "@pane-ade/core";
import { type ReactElement, useEffect, useState } from "react";

function cssVariable(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

// @unit ui.mermaid-diagram Render a Mermaid code fence as an SVG diagram
// Loads mermaid on demand and keeps the strict security level, so
// diagram labels cannot inject HTML or script.
export function MermaidDiagram({ code }: { code: string }): ReactElement {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSvg(null);
    setError(null);
    const source = code.trim();
    if (source.length === 0) {
      setError("empty mermaid diagram");
      return;
    }

    void import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          theme: "base",
          themeVariables: {
            background: cssVariable("--pane-ade-md-bg", "transparent"),
            primaryColor: cssVariable("--pane-ade-md-code-bg", "#f4ede8"),
            primaryTextColor: cssVariable("--pane-ade-md-text", "#575279"),
            primaryBorderColor: cssVariable("--pane-ade-md-border", "#dfdad9"),
            lineColor: cssVariable("--pane-ade-md-muted", "#9893a5"),
            secondaryColor: cssVariable("--pane-ade-md-code-bg", "#f4ede8"),
            tertiaryColor: cssVariable("--pane-ade-md-bg", "transparent"),
            mainBkg: cssVariable("--pane-ade-md-code-bg", "#f4ede8"),
            nodeBorder: cssVariable("--pane-ade-md-border", "#dfdad9"),
            clusterBkg: cssVariable("--pane-ade-md-bg", "transparent"),
            titleColor: cssVariable("--pane-ade-md-heading", "#575279"),
            edgeLabelBackground: cssVariable("--pane-ade-md-bg", "transparent"),
            fontFamily: cssVariable("--pane-ade-ui-font", "ui-sans-serif, system-ui, sans-serif"),
            fontSize: "13px",
          },
        });
        const result = await mermaid.render(newId("mermaid"), source);
        if (!cancelled) setSvg(result.svg);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  return <MermaidView code={code} svg={svg} error={error} />;
}

// @unit ui.mermaid-view Render one state of a Mermaid diagram
export function MermaidView({
  code,
  svg,
  error,
}: {
  code: string;
  svg: string | null;
  error: string | null;
}): ReactElement {
  if (error) {
    return (
      <div data-pane-ade-slot="mermaid-error">
        <p data-pane-ade-slot="mermaid-error-title">mermaid diagram failed</p>
        <pre>{code}</pre>
        <p data-pane-ade-slot="error-message">{error}</p>
      </div>
    );
  }
  if (!svg) return <div data-pane-ade-slot="mermaid-loading">rendering diagram…</div>;
  return (
    <div
      data-pane-ade-slot="mermaid"
      role="img"
      aria-label="Mermaid diagram"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
