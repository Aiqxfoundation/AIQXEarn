# AIQX Foundation Matrix Program (AIQX Matrix X)
## On-Chain 5-Tier Independent Matrix on Solana (Anchor 0.30.1)

### Overview
AIQX Matrix X is an Anchor 0.30.1 Rust program designed for Solana Mainnet-Beta implementing the canonical **5-Tier Independent AIQX Matrix**, permanent sequential member IDs, on-chain sponsor chain verification, a program-owned slot reserve vault PDA, strict Treasury fee isolation, and same-level slot recycling.

- **Token**: AIQX SPL Token (classic SPL Token program, 6 decimals)
- **Live On-Chain Supply**: `4,545,837.844119 AIQX` (queried live from Solana Mainnet)
- **Official Mint**: `AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD`
- **Official Treasury Wallet**: `2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o`
- **Initial Joining Fee**: `100 AIQX` (Tier 1 — Starter)
- **Total Tiers**: 5 Independent Tiers (no prerequisite tier lock)

---

### Strict Treasury & Reserve Rules
1. **Initial Joining (100 AIQX — `register_user`)**:
   - `50 AIQX` → Direct Sponsor (L1)
   - `30 AIQX` → Indirect Upline (L2, or Root fallback)
   - `5 AIQX` → Third-Line Upline (L3, or Root fallback)
   - `15 AIQX` → Program-owned **Slot Reserve Vault PDA** (`["slot_vault"]`)
   - **Treasury receives `0 AIQX`** on initial joining.
2. **Tier Upgrades (Tiers 2–5 — `activate_level`)**:
   - `15%` slot activation fee transfers strictly to the Official Treasury Wallet (`2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o`).
   - `85%` commission pool (`50%` direct, `30%` indirect, `5%` third-line) transfers strictly to verified qualified on-chain uplines (or Root fallback).
3. **Same-Level Slot Recycling (100 AIQX — `recycle_slot`)**:
   - Requires the member's tier slot record to be completely filled (`filled_count >= capacity`).
   - `50 AIQX` → Eligible qualified upline (or Root fallback)
   - `10 AIQX` → Official Treasury Wallet
   - `40 AIQX` → Top 3 downline leaders (`20`, `12`, `8 AIQX`)

---

### Canonical 5-Tier Compensation Table

| Tier | Name | Total Spots | Direct Spots | Recycling Spot | Direct (50%) | Indirect (30%) | Third Line (5%) | Slot Fee (15%) | Total (AIQX) |
|---|---|---|---|---|---|---|---|---|---|
| **1** | Starter | 3 | 2 | 1 | 50 | 30 | 5 | 15 | **100** |
| **2** | Builder | 4 | 3 | 1 | 100 | 60 | 10 | 30 | **200** |
| **3** | Leader | 5 | 4 | 1 | 200 | 120 | 20 | 60 | **400** |
| **4** | Partner | 6 | 5 | 1 | 400 | 240 | 40 | 120 | **800** |
| **5** | Founder | 7 | 6 | 1 | 800 | 480 | 80 | 240 | **1,600** |

---

### Security Safeguards Built Into the Program
- **Mint & owner checks** on every SPL token account (blocks fake token substitution and Treasury redirection).
- **PDA-verified sponsor & upline chain** (`sponsor_account`, `upline2_account`, `upline3_account`) bound directly to stored on-chain records.
- **Self-referral & self-payout blocks** on registration, tier upgrades, and slot recycling.
- **Program-owned `slot_reserve_vault` PDA** enforcing zero Treasury leakage during initial joining.
- **Slot completion gate** requiring `filled_count >= capacity` before recycling resets a cycle.
- **Capped sponsor slot fill** on registration so an unrecycled sponsor cannot block new signups.
- **Boxed accounts & checked integer arithmetic** preventing stack overflows and overflow/underflow bugs.
- **Emergency pause & governance authority transfer** (`set_paused`, `transfer_authority`) gated by `has_one = authority`.
- **Structured Anchor events** (`ProtocolInitialized`, `UserRegistered`, `LevelActivated`, `SlotRecycled`, `PauseStateChanged`, `AuthorityTransferred`).
- **Valid Anchor 0.30.1 IDL** (`idl/aiqx_matrix.json`) with real SHA-256 discriminators.

---

### Mainnet Rent & Deployment Cost Estimates (Measured Live)
At recent Solana Mainnet rent exemption rates (~$60.64/SOL at measurement time):
- **Peak deployer wallet balance needed**: **`1.6 – 2.2 SOL`** (~$97 – $133) to cover program data + temporary deploy buffer.
- **Net permanent cost after deploy** (temporary buffer rent is refunded): **`0.73 – 1.08 SOL`** (~$44 – $65).
- **Per-account rent** (one-time, refundable on close):
  - `ProgramState` PDA (187 B): `~0.0008–0.0022 SOL`
  - `UserAccount` PDA (233 B): `~0.0009–0.0025 SOL`
  - `LevelSlotRecord` PDA (62 B): `~0.0005–0.0013 SOL`
  - SPL Token ATA (165 B): `~0.0008–0.0020 SOL`

---

### Local Build & Mainnet Deployment
This repository is ready to compile and deploy from a machine with **Rust**, **Solana CLI**, and **Anchor 0.30.1** installed:

```bash
cd contracts/aiqx-matrix
bash scripts/deploy-mainnet.sh
```

The deploy script verifies your toolchain and deployer balance (`>= 1.6 SOL`), generates a real program keypair if missing, syncs `declare_id!` and `Anchor.toml` via `anchor keys sync`, runs `anchor build --verifiable`, and deploys to Mainnet-Beta. Immediately after deploying, invoke `initialize(treasury_wallet)` with your deployer wallet to claim Root Member #1 and create the Slot Reserve Vault PDA.
