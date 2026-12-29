import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, Copy, Check, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
  showDetails: boolean;
}

/**
 * Prevents unexpected runtime exceptions from crashing the entire interface.
 * Renders a premium Obsidian & Gold recovery popup matching the app's popup system.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    copied: false,
    showDetails: false,
  };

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
    this.setState({ hasError: false, errorMessage: '', copied: false, showDetails: false });
  };

  private handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(this.state.errorMessage || 'UI error');
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen bg-[#0B0E11] text-[#E6EDF3] flex items-center justify-center p-5 relative overflow-hidden"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 0%, rgba(245,166,35,0.06), transparent 52%), radial-gradient(circle at 50% 100%, rgba(244,63,94,0.05), transparent 48%)',
          }}
        >
          <div
            role="alert"
            className="aiqx-modal-in relative max-w-[420px] w-full rounded-3xl bg-[#0F131A]/95 backdrop-blur-2xl border border-rose-500/25 shadow-[0_28px_72px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden"
          >
            {/* Subtle top hairline shimmer */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/55 to-transparent"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-rose-500/[0.06] via-transparent to-transparent"
            />

            <div className="relative p-6 sm:p-7 space-y-5">
              {/* Brand + semantic alert header */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/aiqx-logo.png"
                    alt="AIQX"
                    className="w-8 h-8 rounded-full object-cover shrink-0"
                  />
                  <span className="font-bold text-sm tracking-tight text-white">
                    AIQX <span className="text-[#F5A623] font-medium">Network</span>
                  </span>
                </div>
                <div className="w-9 h-9 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-[18px] h-[18px] text-rose-400" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-bold tracking-tight text-white">
                  Display interrupted
                </h2>
                <p className="text-xs text-[#9AA4B2] leading-relaxed">
                  Your wallet and on-chain records are completely safe. Restore the view to continue or reload the app.
                </p>
              </div>

              {this.state.errorMessage && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        this.setState((prev) => ({ showDetails: !prev.showDetails }))
                      }
                      className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] inline-flex items-center gap-1 text-[11px] font-medium text-[#A8B3C2] hover:text-white transition-colors cursor-pointer"
                    >
                      <span>{this.state.showDetails ? 'Hide details' : 'View details'}</span>
                      {this.state.showDetails ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={this.handleCopy}
                      className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] inline-flex items-center gap-1 text-[11px] font-medium text-[#A8B3C2] hover:text-white transition-colors cursor-pointer"
                    >
                      {this.state.copied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {this.state.showDetails && (
                    <div className="rounded-xl bg-[#090C10]/90 border border-white/[0.07] px-3.5 py-2.5 text-[11px] font-mono text-[#8B949E] leading-relaxed break-words max-h-24 overflow-y-auto select-all">
                      {this.state.errorMessage}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={this.handleRecover}
                  className="h-10 px-4 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_rgba(245,166,35,0.22)] transition-colors cursor-pointer active:scale-[0.98]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Restore view</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="h-10 px-4 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#E6EDF3] text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98]"
                >
                  Reload page
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
