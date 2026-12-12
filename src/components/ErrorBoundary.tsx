import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 text-center">
          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-8 dark:border-[#263B55] dark:bg-[#101E35]">
            <h1 className="font-display text-2xl font-bold text-[#101E35] dark:text-white">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
