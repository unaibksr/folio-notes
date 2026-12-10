import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches unexpected render errors so mobile users see a recovery prompt
 * instead of a blank screen.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[var(--bg-primary,#FAF8F4)] text-[var(--text-primary,#161513)]">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-color,#E3DDD1)] bg-[var(--bg-elevated,#FFFFFF)] p-6 shadow-lg text-center space-y-3">
            <h1 className="text-base font-semibold">Something went wrong</h1>
            <p className="text-xs text-[var(--text-muted,#746F66)] break-words">
              {this.state.error.message || 'An unexpected error occurred while loading Folio.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl bg-[var(--accent,#B46E1E)] text-white text-xs font-medium cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
