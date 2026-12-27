import React from 'react';
import * as Sentry from '@sentry/react';
import { RefreshCw, TriangleAlert } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Catches render-time crashes so a single bad component never leaves users
 * staring at a blank white screen.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Unhandled UI error:', error, info.componentStack);
    if (Sentry.isEnabled()) {
      Sentry.captureException(error, {
        contexts: { react: { componentStack: info.componentStack } },
      });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-page px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <TriangleAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">Something went wrong</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            The page hit an unexpected problem. Your data is safe. Reload to continue, and if it keeps happening,
            please contact the school administrator.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Reload</span>
          </button>
        </div>
      </div>
    );
  }
}
