import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  FC,
  ReactNode,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Copy,
  Check,
  X,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export type ToastVariant = 'error' | 'warning' | 'success' | 'info';

export interface ToastOptions {
  title?: string;
  detail?: string;
  durationMs?: number;
  retryLabel?: string;
  onRetry?: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  message: string;
  detail?: string;
  durationMs: number;
  retryLabel?: string;
  onRetry?: () => void;
  createdAt: number;
}

export interface FriendlyError {
  title: string;
  message: string;
  detail?: string;
}

/**
 * Translates raw Solana, wallet-adapter, RPC, HTTP, and runtime errors
 * into clear, human-readable popup messages while keeping raw text optional for inspection/copy.
 */
export function formatFriendlyError(
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): FriendlyError {
  let raw = '';
  let name = '';

  if (typeof error === 'string') {
    raw = error.trim();
  } else if (error instanceof Error) {
    raw = error.message || '';
    name = error.name || '';
  } else if (error && typeof error === 'object') {
    const obj = error as Record<string, any>;
    raw = String(obj.message || obj.error?.message || obj.error || '').trim();
    name = String(obj.name || obj.code || '').trim();
  }

  const lower = `${name} ${raw}`.toLowerCase();

  if (!raw && !name) {
    return { title: 'Action Failed', message: fallback };
  }

  if (
    lower.includes('unlock') &&
    (lower.includes('first') || lower.includes('previous') || lower.includes('before'))
  ) {
    return {
      title: 'Previous Tier Required',
      message: raw,
    };
  }

  if (
    lower.includes('user rejected') ||
    lower.includes('rejected the request') ||
    lower.includes('declined') ||
    lower.includes('cancelled') ||
    lower.includes('canceled') ||
    lower.includes('4001')
  ) {
    return {
      title: 'Request Cancelled',
      message: 'You cancelled or declined the request in your wallet.',
    };
  }

  if (lower.includes('walletnotreadyerror') || lower.includes('not detected')) {
    return {
      title: 'Wallet Not Found',
      message: raw || 'Install a supported Solana wallet and try again.',
    };
  }

  if (lower.includes('local network access') || lower.includes('loopback')) {
    return {
      title: 'Local Access Blocked',
      message:
        'Your browser blocked local access required by the wallet adapter. Allow it in browser settings or open inside your wallet browser.',
    };
  }

  if (
    lower.includes('insufficient funds') ||
    lower.includes('insufficient lamports') ||
    lower.includes('insufficient balance') ||
    lower.includes('need 100 aiqx') ||
    lower.includes('need ~0.005 sol')
  ) {
    return {
      title: 'Insufficient Balance',
      message:
        raw.length <= 120 && (raw.includes('AIQX') || raw.includes('SOL'))
          ? raw
          : 'Your wallet does not have enough balance (or SOL for network fees) to complete this transaction.',
      detail: raw && raw.length > 120 ? raw : undefined,
    };
  }

  if (
    lower.includes('blockhash not found') ||
    lower.includes('blockheightexceeded') ||
    lower.includes('transaction expired')
  ) {
    return {
      title: 'Transaction Expired',
      message: 'The network did not confirm your transaction in time. Please try again.',
      detail: raw,
    };
  }

  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      title: 'Network Busy',
      message: 'Too many requests right now. Wait a few seconds and retry.',
      detail: raw,
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('unable to reach') ||
    lower.includes('connection error') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborterror')
  ) {
    return {
      title: 'Connection Issue',
      message: 'Unable to reach the server right now. Check your connection and retry.',
      detail: raw,
    };
  }

  if (
    lower.includes('invalid public key') ||
    lower.includes('invalid address') ||
    lower.includes('invalid sponsor')
  ) {
    return {
      title: 'Invalid Address',
      message:
        raw.length <= 120 ? raw : 'Check the member ID or wallet address and try again.',
    };
  }

  if (lower.includes('not found') || lower.includes('no member found')) {
    return {
      title: 'Not Found',
      message: raw.length <= 120 ? raw : 'The requested record could not be found.',
    };
  }

  if (lower.includes('already processed') || lower.includes('already registered')) {
    return {
      title: 'Already Completed',
      message:
        raw.length <= 140 ? raw : 'This wallet or transaction has already been processed.',
    };
  }

  if (
    lower.includes('signature verification failed') ||
    lower.includes('missing signature')
  ) {
    return {
      title: 'Wallet Signing Error',
      message:
        'Your wallet could not sign this transaction. Reconnect your wallet and try again.',
      detail: raw,
    };
  }

  if (lower.includes('simulation failed') || lower.includes('walletsendtransactionerror')) {
    return {
      title: 'Transaction Failed',
      message: 'The transaction could not be completed on-chain. Verify your balance and try again.',
      detail: raw,
    };
  }

  if (raw.length > 160) {
    return {
      title: 'Action Failed',
      message: fallback,
      detail: `${name ? `${name}: ` : ''}${raw}`,
    };
  }

  return {
    title: 'Something Went Wrong',
    message: raw || fallback,
  };
}

interface ToastContextValue {
  showToast: (variant: ToastVariant, message: string, options?: ToastOptions) => string;
  showError: (error: unknown, options?: ToastOptions & { fallback?: string }) => string;
  showWarning: (message: string, options?: ToastOptions) => string;
  showSuccess: (message: string, options?: ToastOptions) => string;
  showInfo: (message: string, options?: ToastOptions) => string;
  dismissToast: (id: string) => void;
  clearAll: () => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => '',
  showError: () => '',
  showWarning: () => '',
  showSuccess: () => '',
  showInfo: () => '',
  dismissToast: () => {},
  clearAll: () => {},
});

export const useToast = () => useContext(ToastContext);

const MAX_TOASTS = 3;
const DEDUPE_WINDOW_MS = 2500;
const EXIT_ANIMATION_MS = 180;

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  error: 9000,
  warning: 6500,
  success: 4200,
  info: 5000,
};

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    border: string;
    topGlow: string;
    surfaceTint: string;
    iconBg: string;
    iconColor: string;
    progressBar: string;
    titleColor: string;
    retryClass: string;
    Icon: typeof AlertCircle;
  }
> = {
  error: {
    border: 'border-rose-500/25',
    topGlow: 'via-rose-400/55',
    surfaceTint: 'from-rose-500/[0.08] via-transparent to-transparent',
    iconBg: 'bg-rose-500/12 border-rose-500/25',
    iconColor: 'text-rose-400',
    progressBar: 'bg-rose-400/70',
    titleColor: 'text-white',
    retryClass:
      'bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] shadow-[0_2px_10px_rgba(245,166,35,0.25)]',
    Icon: AlertCircle,
  },
  warning: {
    border: 'border-[#F5A623]/30',
    topGlow: 'via-[#F5A623]/65',
    surfaceTint: 'from-[#F5A623]/[0.08] via-transparent to-transparent',
    iconBg: 'bg-[#F5A623]/12 border-[#F5A623]/25',
    iconColor: 'text-[#F5A623]',
    progressBar: 'bg-[#F5A623]/80',
    titleColor: 'text-white',
    retryClass:
      'bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] shadow-[0_2px_10px_rgba(245,166,35,0.25)]',
    Icon: AlertTriangle,
  },
  success: {
    border: 'border-emerald-500/25',
    topGlow: 'via-emerald-400/55',
    surfaceTint: 'from-emerald-500/[0.07] via-transparent to-transparent',
    iconBg: 'bg-emerald-500/12 border-emerald-500/25',
    iconColor: 'text-emerald-400',
    progressBar: 'bg-emerald-400/75',
    titleColor: 'text-white',
    retryClass:
      'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25',
    Icon: CheckCircle2,
  },
  info: {
    border: 'border-white/[0.12]',
    topGlow: 'via-sky-400/45',
    surfaceTint: 'from-sky-400/[0.06] via-transparent to-transparent',
    iconBg: 'bg-sky-500/12 border-sky-400/25',
    iconColor: 'text-sky-400',
    progressBar: 'bg-sky-400/70',
    titleColor: 'text-white',
    retryClass:
      'bg-[#1B2330] hover:bg-[#242F40] text-white border border-white/[0.1]',
    Icon: Info,
  },
};

const ToastCard: FC<{
  item: ToastItem;
  onDismiss: (id: string) => void;
}> = ({ item, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [copied, setCopied] = useState(false);
  const remainingRef = useRef<number>(item.durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const requestDismiss = useCallback(() => {
    if (isExiting) return;
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, EXIT_ANIMATION_MS);
  }, [isExiting, item.id, onDismiss]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (item.durationMs <= 0 || paused || showDetail || isExiting) {
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      requestDismiss();
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      remainingRef.current = Math.max(
        0,
        remainingRef.current - (Date.now() - startedAtRef.current)
      );
    };
  }, [item.durationMs, paused, showDetail, isExiting, requestDismiss]);

  const handleCopyDetail = async () => {
    try {
      await navigator.clipboard.writeText(item.detail || `${item.title}: ${item.message}`);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  const style = VARIANT_STYLES[item.variant];
  const Icon = style.Icon;
  const shouldPauseBar = paused || showDetail || isExiting;

  return (
    <div
      role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : 'status'}
      aria-live={item.variant === 'error' ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto relative overflow-hidden rounded-2xl bg-[#0F131A]/95 backdrop-blur-2xl border ${style.border} shadow-[0_24px_64px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.06)] ${
        isExiting ? 'aiqx-popup-out' : 'aiqx-popup-in'
      }`}
    >
      {/* Subtle top edge specular shimmer */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent ${style.topGlow} to-transparent`}
      />
      {/* Subtle semantic ambient wash */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-gradient-to-b ${style.surfaceTint}`}
      />

      <div className="relative p-4 flex items-start gap-3.5">
        <div
          className={`w-9 h-9 rounded-xl border ${style.iconBg} flex items-center justify-center shrink-0 mt-0.5`}
          aria-hidden="true"
        >
          <Icon className={`w-[18px] h-[18px] ${style.iconColor}`} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h4 className={`text-[13px] font-bold tracking-tight leading-snug ${style.titleColor}`}>
              {item.title}
            </h4>
            <button
              type="button"
              onClick={requestDismiss}
              aria-label="Dismiss notification"
              className="w-7 h-7 -mr-1.5 -mt-1 rounded-lg text-[#7D8590] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="mt-1 text-xs text-[#A8B3C2] leading-relaxed break-words">
            {item.message}
          </p>

          {item.detail && showDetail && (
            <div className="mt-2.5 rounded-xl bg-[#090C10]/90 border border-white/[0.07] p-2.5 font-mono text-[10.5px] text-[#8B949E] leading-relaxed break-all max-h-24 overflow-y-auto select-all">
              {item.detail}
            </div>
          )}

          {(item.onRetry || item.detail) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {item.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    const cb = item.onRetry;
                    requestDismiss();
                    cb?.();
                  }}
                  className={`h-7 px-3 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70 ${style.retryClass}`}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{item.retryLabel || 'Retry'}</span>
                </button>
              )}

              {item.detail && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowDetail((prev) => !prev)}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] inline-flex items-center gap-1 text-[11px] font-medium text-[#A8B3C2] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{showDetail ? 'Hide details' : 'Details'}</span>
                    {showDetail ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyDetail}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] inline-flex items-center gap-1 text-[11px] font-medium text-[#A8B3C2] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copied ? (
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
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Auto-dismiss hairline countdown */}
      {item.durationMs > 0 && (
        <div
          aria-hidden="true"
          className="relative h-[2px] w-full bg-white/[0.04] overflow-hidden"
        >
          <div
            className={`h-full w-full aiqx-progress-bar ${style.progressBar}`}
            style={{
              animationDuration: `${item.durationMs}ms`,
              animationPlayState: shouldPauseBar ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
};

function isBenignGlobalError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    lower.includes('resizeobserver loop') ||
    lower.includes('websocket') ||
    lower.includes('vite:hmr') ||
    lower.includes('local network access') ||
    lower.includes('loopback') ||
    lower.includes('walletconnectionerror') ||
    lower.includes('script error.')
  );
}

export const ToastProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const recentKeysRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setToasts([]);
  }, []);

  const showToast = useCallback(
    (variant: ToastVariant, message: string, options?: ToastOptions): string => {
      const cleanMessage = String(message || '').trim();
      if (!cleanMessage) return '';

      const title =
        options?.title ||
        (variant === 'error'
          ? 'Error'
          : variant === 'warning'
          ? 'Notice'
          : variant === 'success'
          ? 'Success'
          : 'Info');

      const dedupeKey = `${variant}:${title}:${cleanMessage}`;
      const now = Date.now();
      const lastShown = recentKeysRef.current.get(dedupeKey) || 0;
      if (now - lastShown < DEDUPE_WINDOW_MS) {
        return '';
      }
      recentKeysRef.current.set(dedupeKey, now);

      if (recentKeysRef.current.size > 40) {
        for (const [k, ts] of recentKeysRef.current.entries()) {
          if (now - ts > DEDUPE_WINDOW_MS * 4) {
            recentKeysRef.current.delete(k);
          }
        }
      }

      const id = `toast-${++seqRef.current}-${now}`;
      const item: ToastItem = {
        id,
        variant,
        title,
        message: cleanMessage,
        detail: options?.detail,
        durationMs: options?.durationMs ?? DEFAULT_DURATIONS[variant],
        retryLabel: options?.retryLabel,
        onRetry: options?.onRetry,
        createdAt: now,
      };

      setToasts((prev) => [item, ...prev.slice(0, MAX_TOASTS - 1)]);
      return id;
    },
    []
  );

  const showError = useCallback(
    (error: unknown, options?: ToastOptions & { fallback?: string }): string => {
      const formatted = formatFriendlyError(error, options?.fallback);
      return showToast('error', formatted.message, {
        ...options,
        title: options?.title || formatted.title,
        detail: options?.detail ?? formatted.detail,
      });
    },
    [showToast]
  );

  const showWarning = useCallback(
    (message: string, options?: ToastOptions) => showToast('warning', message, options),
    [showToast]
  );

  const showSuccess = useCallback(
    (message: string, options?: ToastOptions) => showToast('success', message, options),
    [showToast]
  );

  const showInfo = useCallback(
    (message: string, options?: ToastOptions) => showToast('info', message, options),
    [showToast]
  );

  // Global safety net for unexpected uncaught runtime/promise errors
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      const raw = event.message || (event.error instanceof Error ? event.error.message : '');
      if (!raw || isBenignGlobalError(raw)) return;
      console.error('[AIQX Runtime Error]', event.error || raw);
      showError(event.error || raw, {
        title: 'Unexpected Error',
        fallback: 'An unexpected error occurred. Try refreshing the page.',
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const raw =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
          ? reason
          : reason?.message || '';
      if (!raw || isBenignGlobalError(raw)) return;
      console.error('[AIQX Unhandled Rejection]', reason);
      showError(reason, {
        fallback: 'An unexpected network or application error occurred.',
      });
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [showError]);

  return (
    <ToastContext.Provider
      value={{
        showToast,
        showError,
        showWarning,
        showSuccess,
        showInfo,
        dismissToast,
        clearAll,
      }}
    >
      {children}

      {/* Top Floating Popup Stack — above header, dialogs, and wallet modal */}
      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          className="fixed top-4 sm:top-5 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-[420px] z-[120] flex flex-col gap-2.5 pointer-events-none"
        >
          {toasts.map((item) => (
            <ToastCard key={item.id} item={item} onDismiss={dismissToast} />
          ))}

          {toasts.length >= 2 && (
            <div className="flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={clearAll}
                className="pointer-events-auto px-3 py-1 rounded-full bg-[#0F131A]/90 hover:bg-[#171D27] backdrop-blur-xl border border-white/[0.08] text-[11px] font-medium text-[#9AA4B2] hover:text-white shadow-lg transition-colors cursor-pointer"
              >
                Clear all ({toasts.length})
              </button>
            </div>
          )}
        </div>
      )}
    </ToastContext.Provider>
  );
};
