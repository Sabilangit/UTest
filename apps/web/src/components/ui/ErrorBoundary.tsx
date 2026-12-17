import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './ErrorState.js';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  compact?: boolean;
  resetKey?: string | number;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[UTest ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      const { fallbackTitle = 'Terjadi kesalahan pada tampilan', compact = false } = this.props;
      return (
        <div className={compact ? '' : 'max-w-xl mx-auto px-4 py-12'}>
          <ErrorState
            title={fallbackTitle}
            message={this.state.error.message || 'Silakan muat ulang untuk melanjutkan.'}
            compact={compact}
            onRetry={() => {
              this.setState({ error: null });
              if (!compact) {
                window.location.reload();
              }
            }}
            retryLabel={compact ? 'Coba Lagi' : 'Muat Ulang'}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
