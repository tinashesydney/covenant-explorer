import { Component, type ErrorInfo, type ReactNode } from "react";
import { copy } from "../copy";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  recover = (): void => {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    window.location.assign(`${url.pathname}${url.search}`);
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <main className="error-boundary">
        <h1>{copy.appName}</h1>
        <p>{copy.appSubtitle}</p>
        <p>The workspace stopped while rendering this study.</p>
        <p className="error-detail">{this.state.error.message}</p>
        <button type="button" onClick={this.recover}>
          {copy.reloadStudies}
        </button>
      </main>
    );
  }
}
