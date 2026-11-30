import { Component, type PropsWithChildren } from "react";

/** Keep a failed route from replacing the dashboard shell. */
export class RouteErrorBoundary extends Component<PropsWithChildren, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <div className="empty-state" role="alert">
          <h1>This page could not load</h1>
          <p className="muted">Reload the dashboard or choose another page from the navigation.</p>
          <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
