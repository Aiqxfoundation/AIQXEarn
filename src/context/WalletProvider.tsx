import React, {
  FC,
  ReactNode,
  useMemo,
  useCallback,
  useState,
  useEffect,
  createContext,
  useContext,
} from 'react';
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
} from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { WalletError, WalletNotReadyError, WalletConnectionError } from '@solana/wallet-adapter-base';
import { getDefaultRpcProxyUrl } from '../lib/solana';
import '@solana/wallet-adapter-react-ui/styles.css';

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

  const onError = useCallback((error: WalletError, adapter?: any) => {
    const adapterName = adapter?.name || 'Wallet';
    console.warn(`[AIQX Wallet] Handled ${error.name} from ${adapterName}:`, error.message);

    if (error.name === 'WalletNotReadyError' || error instanceof WalletNotReadyError) {
      setNotice(
        `${adapterName} extension was not detected. Please install ${adapterName} from their official website to connect.`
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
          window.localStorage.removeItem('walletName');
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
      if (isLocalNetworkAccessError(reason)) {
        try {
          window.localStorage.removeItem('walletName');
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
          // Required: selecting a wallet in the modal only connects it when this is on
          autoConnect
          onError={onError}
        >
          <WalletModalProvider>{children}</WalletModalProvider>
        </SolanaWalletProvider>
      </ConnectionProvider>
    </WalletNoticeContext.Provider>
  );
};
