# EVM local state snapshot and reset runbook

This runbook documents repeatable Anvil local-node workflows for `evm/src/HyperionRouter.sol` and its Foundry deployment scripts (`LocalRails.s.sol`, `Deploy.s.sol`, `Execute.s.sol`, `Smoke.s.sol`, and `Verify.s.sol`).

All commands below assume `evm/` as the working directory and target a local Anvil node on `http://127.0.0.1:8545` (`chainid = 31337`). `LocalRails.s.sol` explicitly refuses any chain ID other than `31337` or `1337`.

## Snapshot and reset primitives

- `cast rpc evm_snapshot --rpc-url http://127.0.0.1:8545` returns a hex snapshot ID (for example `0x0`).
- `cast rpc evm_revert <SNAPSHOT_ID> --rpc-url http://127.0.0.1:8545` restores chain state to `<SNAPSHOT_ID>` and returns `true`. **Note:** Anvil consumes `<SNAPSHOT_ID>` (and any newer snapshot IDs) when reverting; take a new `evm_snapshot` immediately after `evm_revert` if you intend to revert to that checkpoint again.
- `cast rpc anvil_reset --rpc-url http://127.0.0.1:8545` resets the entire in-memory Anvil node back to genesis.
- `anvil --state <PATH>` (or `--dump-state <PATH>` / `--load-state <PATH>`) persists and reloads node state across process restarts.

## Scenario 1: Two-phase deployment, timelock maturity, and in-memory snapshot/revert

Use this scenario to rehearse `Deploy.s.sol` -> `Execute.s.sol` -> `Smoke.s.sol` -> `Verify.s.sol` and rewind to the post-phase-1 checkpoint without redeploying.

1. Start Anvil in a separate terminal:
   ```sh
   anvil --host 127.0.0.1 --port 8545 --chain-id 31337
   ```
2. Capture a clean genesis snapshot before deploying:
   ```sh
   SNAP_GENESIS=$(cast rpc evm_snapshot --rpc-url http://127.0.0.1:8545 | tr -d '"')
   ```
3. Deploy mock rails and phase-1 router/adapters (creates `evm/deployments/local-rails.json` and `evm/deployments/evm-31337-phase1.json`):
   ```sh
   forge script script/LocalRails.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
   forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
   ```
4. Capture a post-phase-1 snapshot before advancing time:
   ```sh
   SNAP_PHASE1=$(cast rpc evm_snapshot --rpc-url http://127.0.0.1:8545 | tr -d '"')
   ```
5. Advance chain time past the timelock delay (86,400 seconds default), execute queued actions, run the smoke transfer, and verify:
   ```sh
   cast rpc evm_increaseTime 86400 --rpc-url http://127.0.0.1:8545
   cast rpc evm_mine --rpc-url http://127.0.0.1:8545
   forge script script/Execute.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
   forge script script/Smoke.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
   forge script script/Verify.s.sol --rpc-url http://127.0.0.1:8545
   ```
6. Rewind to the post-phase-1 checkpoint (and immediately re-snapshot if you will repeat step 5):
   ```sh
   cast rpc evm_revert "$SNAP_PHASE1" --rpc-url http://127.0.0.1:8545
   SNAP_PHASE1=$(cast rpc evm_snapshot --rpc-url http://127.0.0.1:8545 | tr -d '"')
   ```
   Or rewind all the way to genesis:
   ```sh
   cast rpc evm_revert "$SNAP_GENESIS" --rpc-url http://127.0.0.1:8545
   ```

## Scenario 2: Disk-persisted state (`--dump-state` / `--load-state`) for mutating rehearsals

Use this scenario when you want a durable post-activation baseline that survives Anvil restarts while testing pause/unpause, adapter rotation, or outbound transfers.

1. Start Anvil with state persistence enabled:
   ```sh
   mkdir -p tmp
   anvil --host 127.0.0.1 --port 8545 --chain-id 31337 --dump-state tmp/anvil-hyperion-active.json
   ```
2. Run the full activation sequence (`LocalRails.s.sol`, `Deploy.s.sol`, `evm_increaseTime 86400`, `evm_mine`, `Execute.s.sol`), then stop Anvil (`Ctrl-C` / `SIGTERM`) so `--dump-state` flushes `tmp/anvil-hyperion-active.json`.
3. Restart Anvil from that saved baseline (without `--dump-state`, so subsequent mutations do not overwrite the clean baseline):
   ```sh
   anvil --host 127.0.0.1 --port 8545 --chain-id 31337 --load-state tmp/anvil-hyperion-active.json
   ```
4. Run mutating rehearsals (for example `Smoke.s.sol` or governance calls against `HyperionRouter`), then restart Anvil with `--load-state tmp/anvil-hyperion-active.json` whenever you want to reset back to the exact activated baseline.

## What resetting destroys

- **`evm_revert <SNAPSHOT_ID>` destroys**: all blocks, transactions, receipts, contract deployments, storage mutations (including `HyperionRouter` outbound nonces, queued/executed timelock actions, flow-window usage, `OutboundProvenance` append-only records, and `TokenRecoveryManager` liability/recovery state), `block.timestamp` advances, and pending mempool transactions created after `<SNAPSHOT_ID>`. It also invalidates `<SNAPSHOT_ID>` and any snapshots taken after it.
- **`anvil_reset` destroys**: the entire in-memory chain state back to block `0` (all deployed contracts, account balances, nonces, and all `evm_snapshot` IDs).
- **What resetting does NOT destroy**: files written to local disk. `evm/deployments/local-rails.json`, `evm/deployments/evm-31337-phase1.json`, `evm/broadcast/` artifacts, and `tmp/anvil-hyperion-active.json` remain on disk after `evm_revert` or `anvil_reset`. If you revert to `SNAP_GENESIS` or run `anvil_reset`, remove or regenerate `evm/deployments/local-rails.json` and `evm/deployments/evm-31337-phase1.json` before re-running `Execute.s.sol` or `Verify.s.sol`; otherwise those scripts will query addresses that no longer have deployed code.

## What fixture outputs are safe to share

### Safe to share

- `evm/deployments/local-rails.json` and `evm/deployments/evm-31337-phase1.json` when generated against local Anvil (`chainId: 31337`) using Anvil's default test accounts and mock rails.
- Public `Verify.s.sol`, `Smoke.s.sol`, and `forge test --gas-report` stdout summaries (contract addresses, transaction hashes, block numbers, gas tables).
- Local `anvil --dump-state` JSON files **only** when generated exclusively with Anvil's default deterministic accounts and no real keys or private RPC URLs.

### Not safe to share

- Any `.env` files, `SEPOLIA_RPC_URL`, `BASE_SEPOLIA_RPC_URL`, `ARC_TESTNET_RPC_URL`, `ETHERSCAN_API_KEY`, or `BASESCAN_API_KEY` values.
- Shell history or `broadcast/` artifacts if a non-default/real private key (`--private-key`) or authenticated RPC URL was used.
- Local Anvil `31337` fixture outputs must never be presented as public-network deployment or finality evidence.
