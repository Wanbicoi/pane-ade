import { Component, type ReactNode } from "react";
import { Button } from "./button.tsx";

interface ErrorBoundaryProps {
  children: ReactNode;
  label?: string;
  inline?: boolean;
  /** Heading for the full-pane fallback; defaults to "<label> failed to render". */
  title?: string;
  /** Label for the retry button; defaults to "reload pane". */
  retryLabel?: string;
  /** Replace the default state reset, for example with a page reload. */
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  // @unit ui.error-boundary-catch Log a crashed pane or entry
  override componentDidCatch(error: Error): void {
    console.error(`[pane-ade] ${this.props.label ?? "pane"} crashed:`, error);
  }

  // @unit ui.error-boundary-render Render the children, or the failure fallback once one threw
  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    if (this.props.inline) {
      return (
        <span data-pane-ade-slot="entry-error" title={this.state.error.message}>
          {this.props.label ?? "entry"} failed
        </span>
      );
    }
    return (
      <div data-pane-ade-slot="error-boundary">
        <div data-pane-ade-slot="error-inner">
          <p data-pane-ade-slot="error-title">
            {this.props.title ?? `${this.props.label ?? "pane"} failed to render`}
          </p>
          <p data-pane-ade-slot="error-message">{this.state.error.message}</p>
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              if (this.props.onRetry) this.props.onRetry();
              else this.setState({ error: null });
            }}
          >
            {this.props.retryLabel ?? "reload pane"}
          </Button>
        </div>
      </div>
    );
  }
}
