import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, Copy, Check } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
}

/**
 * Prevents unexpected runtime exceptions from crashing the entire interface.
 * Renders a minimal Obsidian & Gold recovery popup with copyable error details.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false, errorMessage: '', copied: false };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AIQX UI Guard] Caught render error:', error, info?.componentStack);
  }

  private handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '', copied: false });
  };

  private handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(this.state.errorMessage || 'UI error');
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E11] text-[#E6EDF3] flex items-center justify-center px-6">
          <div
            role="alert"
            className="max-w-sm w-full rounded-2xl bg-[#11161E] border border-rose-500/30 shadow-2xl p-6 text-center space-y-4"
          >
            <img
              src="/aiqx-logo.png"
              alt="AIQX"
              className="w-10 h-10 rounded-full object-cover mx-auto ring-1 ring-[#1E2533]"
            />
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-white">Display interrupted</h2>
              <p className="text-xs text-[#8B949E] leading-relaxed">
                Your wallet and on-chain records are completely safe. You can restore the view or reload.
              </p>
            </div>
            {this.state.errorMessage && (
              <div className="rounded-lg bg-[#0B0E11] border border-[#1E2533] px-3 py-2 text-[11px] font-mono text-[#8B949E] break-words text-left max-h-20 overflow-y-auto">
                {this.state.errorMessage}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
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
              {this.state.errorMessage && (
                <button
                  type="button"
                  onClick={this.handleCopy}
                  className="px-3 py-2 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] border border-[#1E2533] text-[#8B949E] hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {this.state.copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
