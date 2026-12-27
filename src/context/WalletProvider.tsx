import React, {
  FC,
  ReactNode,
  useMemo,
  useCallback,
  useState,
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

    if (error.name === 'WalletConnectionError' || error instanceof WalletConnectionError) {
      if (error.message.includes('Local Network Access') || error.message.includes('permission denied')) {
        setNotice(
          'Browser local network access was blocked. Allow wallet extension access or open the app in a standard browser tab.'
        );
      } else {
        setNotice(`${adapterName} connection request was cancelled or declined.`);
      }
      return;
    }

    setNotice(error.message || 'An error occurred while connecting to the wallet.');
  }, []);

  return (
    <WalletNoticeContext.Provider value={{ notice, clearNotice, showNotice }}>
      <ConnectionProvider endpoint={endpoint} config={connectionConfig}>
        <SolanaWalletProvider
          wallets={wallets}
          autoConnect={false}
          onError={onError}
        >
          <WalletModalProvider>{children}</WalletModalProvider>
        </SolanaWalletProvider>
      </ConnectionProvider>
    </WalletNoticeContext.Provider>
  );
};
