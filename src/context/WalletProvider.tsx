import React, {
  FC,
  ReactNode,
  useMemo,
  useCallback,
  useState,
  useEffect,
  useRef,
  createContext,
  useContext,
} from 'react';
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
  useWallet,
} from '@solana/wallet-adapter-react';
import { WalletModalProvider, useWalletModal } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import {
  Adapter,
  WalletError,
  WalletNotReadyError,
  WalletConnectionError,
  WalletReadyState,
} from '@solana/wallet-adapter-base';
import { getDefaultRpcProxyUrl } from '../lib/solana';
import '@solana/wallet-adapter-react-ui/styles.css';

const WALLET_STORAGE_KEY = 'walletName';
const MOBILE_WALLET_ADAPTER_NAME = 'Mobile Wallet Adapter';

function readStoredWalletName(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'string' ? parsed : raw;
    } catch {
      return raw.replace(/^"|"$/g, '');
    }
  } catch {
    return null;
  }
}

function isLocalNetworkAccessError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; message?: string; code?: string; error?: { message?: string; code?: string } };
  const msg = `${err.message || ''} ${err.error?.message || ''}`.toLowerCase();
  const code = `${err.code || ''} ${err.error?.code || ''}`.toUpperCase();
  return (
    msg.includes('local network access') ||
    msg.includes('loopback') ||
    code.includes('ERROR_LOOPBACK_ACCESS_BLOCKED')
  );
}

function isSignatureVerificationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { message?: string; error?: { message?: string } };
  const msg = `${err.message || ''} ${err.error?.message || ''}`.toLowerCase();
  return msg.includes('signature verification failed') || msg.includes('missing signature');
}

interface WalletNoticeContextValue {
  notice: string | null;
  clearNotice: () => void;
  showNotice: (msg: string) => void;
}

const WalletNoticeContext = createContext<WalletNoticeContextValue>({
  notice: null,
  clearNotice: () => {},
  showNotice: () => {},
});

export const useWalletNotice = () => useContext(WalletNoticeContext);

// Makes every pick in the wallet modal do something. The adapter library ignores a pick of the
// wallet that is already selected, and stays silent when the picked wallet is not on this device.
const WalletSelectionGuard: FC = () => {
  const { wallet, connected, connecting, select } = useWallet();
  const { visible } = useWalletModal();
  const { showNotice } = useWalletNotice();
  const wasVisibleRef = useRef(false);
  const awaitingPickRef = useRef(false);

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!justOpened) return;
    awaitingPickRef.current = true;
    // Forget a selection that never connected, so picking it again retries
    if (wallet && !connected && !connecting) select(null);
  }, [visible, wallet, connected, connecting, select]);

  useEffect(() => {
    if (visible || !wallet || !awaitingPickRef.current) return;
    awaitingPickRef.current = false;
    if (wallet.readyState !== WalletReadyState.NotDetected) return;

    const { name, url } = wallet.adapter;
    select(null);
    // Android browsers have no extensions: reopen this page inside the Phantom app
    if (name === 'Phantom' && /android/i.test(navigator.userAgent)) {
      const page = encodeURIComponent(window.location.href);
      const ref = encodeURIComponent(window.location.origin);
      window.location.href = `https://phantom.app/ul/browse/${page}?ref=${ref}`;
      return;
    }
    showNotice(`${name} was not detected on this device. Install it from ${url} and reload this page.`);
  }, [visible, wallet, select, showNotice]);

  return null;
};

interface Props {
  children: ReactNode;
  rpcUrl?: string;
}

export const WalletProvider: FC<Props> = ({ children, rpcUrl }) => {
  // Always default to same-origin server RPC proxy so network matches backend (no devnet/mainnet split)
  // and paid RPC keys remain strictly server-side.
  const endpoint = useMemo(() => rpcUrl || getDefaultRpcProxyUrl(), [rpcUrl]);
  const [notice, setNotice] = useState<string | null>(null);

  const clearNotice = useCallback(() => setNotice(null), []);
  const showNotice = useCallback((msg: string) => setNotice(msg), []);

  // Track silent background reload reconnect so we avoid noisy transient popups on refresh,
  // and skip ONLY the initial reload auto-connect for Mobile Wallet Adapter (without breaking
  // explicit clicks on Mobile Wallet Adapter inside the modal).
  const isAutoConnectingRef = useRef(false);
  const autoConnectTimerRef = useRef<number | null>(null);
  const userInitiatedSelectionRef = useRef(false);
  const skipInitialMwaReloadRef = useRef(
    readStoredWalletName() === MOBILE_WALLET_ADAPTER_NAME
  );

  // Detect explicit user selection inside the wallet modal before wallet-adapter fires autoConnect(adapter)
  useEffect(() => {
    const markUserSelection = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest('.wallet-adapter-modal')) {
        userInitiatedSelectionRef.current = true;
        skipInitialMwaReloadRef.current = false;
      }
    };
    window.addEventListener('pointerdown', markUserSelection, true);
    window.addEventListener('click', markUserSelection, true);
    return () => {
      window.removeEventListener('pointerdown', markUserSelection, true);
      window.removeEventListener('click', markUserSelection, true);
      if (autoConnectTimerRef.current !== null) {
        window.clearTimeout(autoConnectTimerRef.current);
      }
    };
  }, []);

  // Only real Solana wallet adapters (no fake/burner preview wallets)
  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
    ],
    []
  );

  // Use HTTP-only polling via proxy; disable WS endpoint attempts against /api/rpc
  const connectionConfig = useMemo(
    () => ({
      commitment: 'confirmed' as const,
      confirmTransactionInitialTimeout: 60_000,
    }),
    []
  );

  const handleAutoConnect = useCallback(async (adapter: Adapter): Promise<boolean> => {
    // Allow explicit user clicks from the wallet modal to connect any adapter immediately.
    if (userInitiatedSelectionRef.current) {
      userInitiatedSelectionRef.current = false;
      skipInitialMwaReloadRef.current = false;
      isAutoConnectingRef.current = false;
      return true;
    }

    // Mobile Wallet Adapter invokes #connect(true) without returning/catching its promise,
    // which triggers loopback/LNA browser blocks on silent page reload.
    if (adapter.name === MOBILE_WALLET_ADAPTER_NAME && skipInitialMwaReloadRef.current) {
      skipInitialMwaReloadRef.current = false;
      try {
        window.localStorage.removeItem(WALLET_STORAGE_KEY);
      } catch {
        // Ignore storage errors inside restricted contexts
      }
      return false;
    }

    isAutoConnectingRef.current = true;
    if (autoConnectTimerRef.current !== null) {
      window.clearTimeout(autoConnectTimerRef.current);
    }
    autoConnectTimerRef.current = window.setTimeout(() => {
      isAutoConnectingRef.current = false;
      autoConnectTimerRef.current = null;
    }, 3500);

    return true;
  }, []);

  const onError = useCallback((error: WalletError, adapter?: any) => {
    const adapterName = adapter?.name || 'Wallet';
    console.warn(`[AIQX Wallet] Handled ${error.name} from ${adapterName}:`, error.message);

    // Suppress noisy transient warnings fired during silent background reconnect on reload
    if (
      isAutoConnectingRef.current &&
      (error.name === 'WalletConnectionError' ||
        error instanceof WalletConnectionError ||
        error.name === 'WalletNotReadyError' ||
        error instanceof WalletNotReadyError ||
        isLocalNetworkAccessError(error))
    ) {
      if (isLocalNetworkAccessError(error)) {
        try {
          window.localStorage.removeItem(WALLET_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }

    if (error.name === 'WalletNotReadyError' || error instanceof WalletNotReadyError) {
      setNotice(
        `${adapterName} extension was not detected. Please install ${adapterName} from their official website to connect.`
      );
      return;
    }

    if (isSignatureVerificationError(error)) {
      setNotice(
        'Your wallet could not sign this transaction. Reconnect your wallet (or switch back to the connected account) and try again.'
      );
      return;
    }

    if (
      error.name === 'WalletConnectionError' ||
      error instanceof WalletConnectionError ||
      isLocalNetworkAccessError(error)
    ) {
      if (isLocalNetworkAccessError(error) || (error.message || '').toLowerCase().includes('permission denied')) {
        try {
          window.localStorage.removeItem(WALLET_STORAGE_KEY);
        } catch {
          // Ignore storage errors inside restricted contexts
        }
        setNotice(
          'Browser blocked local network access needed for Mobile Wallet Adapter. Allow local network access in browser settings or open this app inside your wallet app.'
        );
      } else {
        setNotice(`${adapterName} connection request was cancelled or declined.`);
      }
      return;
    }

    setNotice(error.message || 'An error occurred while connecting to the wallet.');
  }, []);

  // @solana-mobile/wallet-adapter-mobile's connect()/autoConnect() invokes #connect() without
  // returning or catching the promise, so loopback/LNA errors escape as unhandled rejections
  // even after WalletProvider's onError fires. Catch only those wallet connection rejections cleanly.
  useEffect(() => {
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const isWalletConnectErr =
        reason instanceof WalletConnectionError ||
        (reason &&
          typeof reason === 'object' &&
          (reason as { name?: string }).name === 'WalletConnectionError') ||
        isLocalNetworkAccessError(reason);

      if (!isWalletConnectErr) return;

      event.preventDefault();
      if (isAutoConnectingRef.current) {
        if (isLocalNetworkAccessError(reason)) {
          try {
            window.localStorage.removeItem(WALLET_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
        }
        return;
      }

      if (isLocalNetworkAccessError(reason)) {
        try {
          window.localStorage.removeItem(WALLET_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
        setNotice(
          'Browser blocked local network access needed for Mobile Wallet Adapter. Allow local network access in browser settings or open this app inside your wallet app.'
        );
      } else {
        const msg =
          reason instanceof Error && reason.message
            ? reason.message
            : 'Wallet connection request was cancelled or declined.';
        setNotice(msg);
      }
    };

    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  return (
    <WalletNoticeContext.Provider value={{ notice, clearNotice, showNotice }}>
      <ConnectionProvider endpoint={endpoint} config={connectionConfig}>
        <SolanaWalletProvider
          wallets={wallets}
          localStorageKey={WALLET_STORAGE_KEY}
          // Keeps Phantom/Solflare/etc. connected across reloads and connects wallets clicked in the modal
          autoConnect={handleAutoConnect}
          onError={onError}
        >
          <WalletModalProvider>
            <WalletSelectionGuard />
            {children}
          </WalletModalProvider>
        </SolanaWalletProvider>
      </ConnectionProvider>
    </WalletNoticeContext.Provider>
  );
};
