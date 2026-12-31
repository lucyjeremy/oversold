import { Component, type ReactNode } from "react";
import { report } from "./reporting";

export class ErrorPage extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: unknown) {
    report(error, "page");
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="lost">
        <h1>The box office closed early</h1>
        <p>Something broke on this page. Reload it to try again.</p>
        <button className="button" onClick={() => location.reload()}>Reload the page</button>
      </main>
    );
  }
}
