import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Alder UI error boundary caught an unexpected error:', error.message, info.componentStack);
  }

  private handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false });
    }
  };

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-screen bg-[#F8F8F6] text-[#111110] flex items-center justify-center p-6"
      >
        <div className="w-full max-w-md bg-white border border-[#E5E5E0] rounded-2xl p-8 shadow-sm text-center">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2F2EE] text-[#111110]">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[#111110]">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm text-[#575752] leading-relaxed">
            Your saved workspace data is safe. Reload the page to restore Alder cleanly.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#111110] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#2B2B28] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Reload Workspace
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl border border-[#E5E5E0] bg-white px-5 py-2.5 text-sm font-medium text-[#111110] hover:bg-[#F5F5F2] transition-colors cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
