#!/usr/bin/env bash
set -euo pipefail

# AIQX Foundation Matrix Program — Mainnet Deployment Script
# Target Network: Solana Mainnet-Beta
# Treasury Wallet: 2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o
# Official Mint:   AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD (6 decimals)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

RPC_URL="${SOLANA_MAINNET_RPC:-https://api.mainnet-beta.solana.com}"
KEYPAIR_PATH="${SOLANA_DEPLOYER_KEYPAIR:-$HOME/.config/solana/id.json}"
PROGRAM_SO="target/deploy/aiqx_matrix.so"
PROGRAM_KEYPAIR="target/deploy/aiqx_matrix-keypair.json"
PLACEHOLDER_ID="AiqxMatrix1111111111111111111111111111111111"
MIN_SOL="1.6"

echo "=========================================================="
echo "AIQX FOUNDATION MATRIX PROGRAM — SOLANA MAINNET DEPLOYER"
echo "=========================================================="

for tool in solana anchor rustc cargo; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "ERROR: Required tool '$tool' is not installed on this machine." >&2
    exit 1
  fi
done

if [ ! -f "$KEYPAIR_PATH" ]; then
  echo "ERROR: Deployer keypair not found at $KEYPAIR_PATH" >&2
  exit 1
fi

echo "1. Configuring Solana CLI for Mainnet..."
solana --version
anchor --version
solana config set --url "$RPC_URL" --keypair "$KEYPAIR_PATH" >/dev/null

echo "2. Checking deployer wallet balance (recommended >= ${MIN_SOL} SOL for buffer + rent)..."
BALANCE_RAW="$(solana balance "$KEYPAIR_PATH" | awk '{print $1}')"
echo "   Deployer wallet: $(solana address -k "$KEYPAIR_PATH")"
echo "   Current balance: ${BALANCE_RAW} SOL"
BALANCE_OK="$(node -e "console.log(Number('${BALANCE_RAW}') >= Number('${MIN_SOL}') ? 'yes' : 'no')")"
if [ "$BALANCE_OK" != "yes" ]; then
  echo "ERROR: Insufficient balance (${BALANCE_RAW} SOL). Fund deployer with at least ${MIN_SOL} SOL before deploying." >&2
  exit 1
fi

echo "3. Checking Program ID keypair..."
if [ ! -f "$PROGRAM_KEYPAIR" ]; then
  echo "   Generating new program keypair at $PROGRAM_KEYPAIR..."
  solana-keygen new --no-bip39-passphrase -o "$PROGRAM_KEYPAIR"
fi

REAL_PROGRAM_ID="$(solana address -k "$PROGRAM_KEYPAIR")"
if [ "$REAL_PROGRAM_ID" = "$PLACEHOLDER_ID" ] || grep -q "$PLACEHOLDER_ID" programs/aiqx-matrix/src/lib.rs; then
  echo "   Syncing declare_id! and Anchor.toml to real Program ID: $REAL_PROGRAM_ID"
  anchor keys sync
fi

echo "4. Building verified Anchor program binary..."
anchor build --verifiable

if [ ! -f "$PROGRAM_SO" ]; then
  echo "ERROR: Expected compiled binary not found at $PROGRAM_SO" >&2
  exit 1
fi

echo "5. Deploying program to Solana Mainnet-Beta..."
solana program deploy \
  --program-id "$PROGRAM_KEYPAIR" \
  --keypair "$KEYPAIR_PATH" \
  "$PROGRAM_SO"

echo "6. Deployment complete!"
echo "   Program ID: $REAL_PROGRAM_ID"
echo "   Explorer:   https://explorer.solana.com/address/$REAL_PROGRAM_ID"
echo ""
echo "IMPORTANT NEXT STEP:"
echo "  Immediately invoke 'initialize(treasury_wallet)' using your deployer wallet"
echo "  so your authority claims Root Member #1 and initializes the slot reserve vault PDA."
echo "  If a deploy was interrupted, reclaim temporary buffer rent with:"
echo "    solana program show --buffers && solana program close <BUFFER_PUBKEY>"
