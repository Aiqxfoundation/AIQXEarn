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
 * into clear, human-readable popup messages while keeping raw text optional for support.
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
      message: raw || 'Please install a supported wallet extension and try again.',
    };
  }

  if (lower.includes('local network access') || lower.includes('loopback')) {
    return {
      title: 'Local Access Blocked',
      message:
        'Your browser blocked local access required by the wallet adapter. Allow it in browser settings or open this app inside your wallet browser.',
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
      message: 'Too many requests right now. Please wait a few seconds and try again.',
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
      message: 'Unable to reach the server or network right now. Check your connection and retry.',
      detail: raw,
    };
  }

  if (lower.includes('invalid public key') || lower.includes('invalid address') || lower.includes('invalid sponsor')) {
    return {
      title: 'Invalid Address',
      message: raw.length <= 120 ? raw : 'Please check the member ID or wallet address and try again.',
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
      message: raw.length <= 140 ? raw : 'This wallet or transaction has already been processed.',
    };
  }

  if (lower.includes('simulation failed') || lower.includes('walletsendtransactionerror')) {
    return {
      title: 'Transaction Failed',
      message: 'The transaction could not be completed on-chain. Verify your balance and try again.',
      detail: raw,
    };
  }

  // Keep clean short server errors as-is; tuck verbose technical strings into copyable details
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

const MAX_TOASTS = 4;
const DEDUPE_WINDOW_MS = 2500;

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  error: 9000,
  warning: 7000,
  success: 4500,
  info: 5000,
};

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    border: string;
    rail: string;
    iconColor: string;
    titleColor: string;
    Icon: typeof AlertCircle;
  }
> = {
  error: {
    border: 'border-rose-500/35',
    rail: 'bg-rose-500',
    iconColor: 'text-rose-400',
    titleColor: 'text-rose-100',
    Icon: AlertCircle,
  },
  warning: {
    border: 'border-[#F5A623]/40',
    rail: 'bg-[#F5A623]',
    iconColor: 'text-[#F5A623]',
    titleColor: 'text-white',
    Icon: AlertTriangle,
  },
  success: {
    border: 'border-emerald-500/35',
    rail: 'bg-emerald-500',
    iconColor: 'text-emerald-400',
    titleColor: 'text-white',
    Icon: CheckCircle2,
  },
  info: {
    border: 'border-sky-500/35',
    rail: 'bg-sky-400',
    iconColor: 'text-sky-400',
    titleColor: 'text-white',
    Icon: Info,
  },
};

const ToastCard: FC<{ item: ToastItem; onDismiss: (id: string) => void }> = ({
  item,
  onDismiss,
}) => {
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState(false);
  const remainingRef = useRef<number>(item.durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (item.durationMs <= 0 || paused) {
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
    };
  }, [item.id, item.durationMs, paused, onDismiss]);

  const handleCopyDetail = async () => {
    try {
      await navigator.clipboard.writeText(item.detail || `${item.title}: ${item.message}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  const style = VARIANT_STYLES[item.variant];
  const Icon = style.Icon;

  return (
    <div
      role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : 'status'}
      aria-live={item.variant === 'error' ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto relative overflow-hidden rounded-xl bg-[#11161E]/95 backdrop-blur-md border ${style.border} shadow-[0_16px_40px_rgba(0,0,0,0.65)] transition-all duration-200`}
    >
      {/* Left semantic rail */}
      <span aria-hidden="true" className={`absolute left-0 top-0 bottom-0 w-[3px] ${style.rail}`} />

      <div className="pl-4 pr-3 py-3 flex items-start gap-3">
        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.iconColor}`} aria-hidden="true" />

        <div className="flex-1 min-w-0 space-y-1">
          <div className={`text-xs font-semibold leading-snug ${style.titleColor}`}>
            {item.title}
          </div>
          <p className="text-[11px] text-[#B0BAC9] leading-relaxed break-words">
            {item.message}
          </p>

          {(item.onRetry || item.detail) && (
            <div className="pt-1 flex flex-wrap items-center gap-3">
              {item.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    const cb = item.onRetry;
                    onDismiss(item.id);
                    cb?.();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{item.retryLabel || 'Retry'}</span>
                </button>
              )}

              {item.detail && (
                <button
                  type="button"
                  onClick={handleCopyDetail}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7D8590] hover:text-white transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy details</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="p-1 -mr-1 -mt-0.5 rounded-lg text-[#6E7681] hover:text-white hover:bg-[#1C2331] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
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

      // Keep dedupe cache small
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

      setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), item]);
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

      {/* Floating Popup Stack */}
      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[360px] z-[90] flex flex-col gap-2.5 pointer-events-none"
        >
          {toasts.map((item) => (
            <ToastCard key={item.id} item={item} onDismiss={dismissToast} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
};
