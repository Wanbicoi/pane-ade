import { ErrorBoundary } from "@pane-ade/ui/host";
import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
}

// @unit client.shell-boundary Replace a crashed shell with a full-page message and a reload
// Pane boundaries keep one pane alive; this one covers the shell
// itself, where a render crash would otherwise leave a blank page.
export function ShellBoundary({ children }: Props) {
  return (
    <ErrorBoundary
      label="pane-ade"
      title="pane-ade failed to render"
      retryLabel="reload app"
      onRetry={() => window.location.reload()}
    >
      {children}
    </ErrorBoundary>
  );
}
