import { Component, type ReactNode } from 'react';
import i18n from '@/i18n';
import { reportError } from '@/features/monitoring';

/** A screen that failed because this phone still has pieces of an older Kopor (just updated). */
const STALE = /dynamically imported module|Importing a module script failed|Unable to preload|ChunkLoadError|Loading chunk/i;
const RELOADED = 'kopor.autoReload';

/**
 * Fixes itself before asking for help. Records are never lost (they are saved as they are entered), so when a
 * screen crashes Kopor first quietly tries it once more; if the cause is an old copy of the app after an update,
 * it reloads by itself (once). Only if that does not help does the person see a short message with Try again,
 * Home and Reload. Passing `resetKey` (the current route) clears the error when the user navigates, so one failed
 * screen never blocks the rest of the app.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean; retried: boolean }> {
  state = { failed: false, retried: false };
  private timer: number | undefined;
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (STALE.test(msg)) {
      let done = false;
      try { done = sessionStorage.getItem(RELOADED) === '1'; sessionStorage.setItem(RELOADED, '1'); } catch { /* private mode */ }
      if (!done) { location.reload(); return; }
    }
    console.error('Kopor screen error:', error);
    reportError(error);
    // A passing glitch (a record changing mid-draw, a slow phone): try the screen once more by itself.
    if (!this.state.retried) this.timer = window.setTimeout(() => this.setState({ failed: false, retried: true }), 400);
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && (this.state.failed || this.state.retried)) this.setState({ failed: false, retried: false });
  }
  componentWillUnmount() { window.clearTimeout(this.timer); }
  render() {
    if (!this.state.failed) return this.props.children;
    if (!this.state.retried) return null; // the quiet second try is coming (400 ms)
    return (
      <div className="shell"><div className="content" style={{ paddingTop: '20vh', textAlign: 'center', alignItems: 'center' }} data-testid="crash-screen">
        <div className="boot-logo">K</div>
        <h1 style={{ fontSize: 20 }}>{i18n.t('crash.title')}</h1>
        <p className="muted">{i18n.t('crash.text')}</p>
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => this.setState({ failed: false })}>{i18n.t('crashx.retry')}</button>
          <button className="btn" onClick={() => { location.hash = '#/'; this.setState({ failed: false, retried: false }); }}>{i18n.t('crashx.home')}</button>
          <button className="btn ghost" onClick={() => location.reload()}>{i18n.t('crash.reload')}</button>
        </div>
      </div></div>
    );
  }
}
