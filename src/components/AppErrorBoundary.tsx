import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/**
 * Prevents unexpected runtime exceptions from crashing the entire interface.
 * Renders a minimal Obsidian & Gold recovery view with instant one-click restore.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AIQX UI Guard] Caught render error:', error, info?.componentStack);
  }

  private handleRecover = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E11] text-[#E6EDF3] flex items-center justify-center px-6">
          <div className="max-w-sm w-full rounded-2xl bg-[#11161E] border border-[#1E2533] p-6 text-center space-y-4">
            <img
              src="/aiqx-logo.png"
              alt="AIQX"
              className="w-10 h-10 rounded-full object-cover mx-auto ring-1 ring-[#1E2533]"
            />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">Display interrupted</h2>
              <p className="text-xs text-[#8B949E]">
                Your account and on-chain records are safe.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleRecover}
                className="px-4 py-2 rounded-lg bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restore view</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] border border-[#1E2533] text-[#C9D1D9] text-xs font-medium transition-colors cursor-pointer"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
