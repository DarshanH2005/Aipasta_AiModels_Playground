import React from 'react';
import { IconAlertTriangle, IconRefresh, IconHome } from '@tabler/icons-react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Error Boundary caught an error:', error, errorInfo);

    this.setState({
      error,
      errorInfo,
    });

    if (process.env.NODE_ENV === 'production') {
      console.error('Production error:', { error, errorInfo });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  handleGoHome = () => {
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-[var(--bg-surface)] border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xl p-8 text-center">
            <div className="mb-6">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <IconAlertTriangle className="w-7 h-7" aria-hidden="true" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 mb-2">
                Something went wrong
              </h1>
              <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
                We encountered an unexpected error. Your conversations and account data remain safe.
              </p>
            </div>

            {process.env.NODE_ENV === 'development' && this.state.error && (
              <div className="mb-6 p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 rounded-xl text-left">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-rose-800 dark:text-rose-300 mb-1.5">
                  Debug Information
                </h2>
                <pre className="text-xs text-rose-700 dark:text-rose-300 whitespace-pre-wrap overflow-auto max-h-40 font-mono">
                  {this.state.error.toString()}
                  {this.state.errorInfo && this.state.errorInfo.componentStack}
                </pre>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium rounded-xl shadow-sm active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
              >
                <IconRefresh className="w-4 h-4" aria-hidden="true" />
                Try Again
              </button>

              <button
                type="button"
                onClick={this.handleGoHome}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-900 dark:text-zinc-100 text-sm font-medium rounded-xl active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
              >
                <IconHome className="w-4 h-4" aria-hidden="true" />
                Go Home
              </button>
            </div>

            <p className="mt-5 text-xs text-slate-500 dark:text-zinc-500">
              If the issue persists, reload the page or contact support.
            </p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
