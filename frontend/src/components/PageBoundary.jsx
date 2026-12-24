import { Component } from 'react';

/** Scope render and rejected import failures to one route. Keep workspace navigation usable. */
export default class PageBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    // A rejected lazy import is cached. Reload the same URL through the normal tenant gates.
    return (
      <section className="state state--error" role="alert">
        <h2 className="state__title">This page couldn’t open</h2>
        <p className="state__text">Reload to try again, or choose another page in the workspace.</p>
        <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    );
  }
}
