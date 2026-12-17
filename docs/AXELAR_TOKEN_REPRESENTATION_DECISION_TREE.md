# Axelar Token-Representation Decision Tree

This guide explains how to match a source asset registry entry (for example in `deployments/stellar-testnet-phase1.json` or `HyperionRouter`) to the expected destination token through `hyperion-adapter-axelar` (`soroban/crates/hyperion-adapter-axelar/src/lib.rs`) and Axelar Interchain Token Service (ITS).

**Core rule:** Symbols, names, and decimals never qualify a token mapping. Identity is established only by exact Soroban `Address` / contract identity, Axelar `token_id: BytesN<32>`, `axelar_chain` + `peer: BytesN<20>` link binding, and ITS `registered_token_address(token_id)` + `token_manager_type(token_id)` agreement.

## Decision Tree

```mermaid
flowchart TD
    Start["Source asset registry entry (token Address, chain, symbol, decimals)"]
    --> LocalFwd{"1. Local forward mapping\ntoken_id_for(token) exists?"}

    LocalFwd -- "No" --> BlkNotMapped["BLOCKED: TokenNotMapped\n(Run map_token after ITS check)"]
    LocalFwd -- "Yes (token_id)" --> LocalRev{"2. Reverse mapping\ntoken_for(token_id) == token?"}

    LocalRev -- "No" --> BlkRevMismatch["BLOCKED: ReverseMappingMismatch\n(Refuse inbound & outbound)"]
    LocalRev -- "Yes" --> ItsReg{"3. ITS canonical registration\nits.registered_token_address(token_id)"}

    ItsReg -- "None / error" --> BlkUnreg["BLOCKED: UnregisteredTokenId"]
    ItsReg -- "reg != token" --> BlkRailMismatch["BLOCKED: RailTokenMismatch(reg)\n(Symbol may match, contract does not!)"]
    ItsReg -- "reg == token" --> MgrType{"4. Manager type\nits.token_manager_type(token_id)"}

    MgrType -- "Unreadable / unknown raw u32" --> BlkMgr["BLOCKED: ManagerTypeUnreadable\nor UnknownManagerType(raw)"]
    MgrType -- "LockUnlock / LockUnlockFee\n(or Burn/Mint)" --> LockCheck{"5. If LockUnlock:\ndeployed_token_manager(token_id)?"}

    LockCheck -- "Missing" --> BlkMgrUnavail["BLOCKED: ManagerUnavailable"]
    LockCheck -- "Present / N/A" --> ChainLink{"6. Destination link\nget_link(chain) & is_chain_enabled(chain)?"}

    ChainLink -- "Not linked / disabled" --> BlkChain["BLOCKED: ChainNotLinked\nor ChainDisabled"]
    ChainLink -- "Linked & enabled\n(axelar_chain, peer)" --> ItsTrust{"7. Rail chain trust\nits.is_trusted_chain(axelar_chain)?"}

    ItsTrust -- "false" --> BlkUntrusted["BLOCKED: ChainNotTrusted"]
    ItsTrust -- "true" --> DestCap{"8. Destination capability\nget_destination_capability(chain, token_id)"}

    DestCap -- "Missing or link/peer changed" --> BlkNoCap["BLOCKED: CapabilityNotAdmitted\n(Re-run set_destination_capability)"]
    DestCap -- "Admitted manager_type != live" --> BlkStale["BLOCKED: CapabilityStale(admitted)"]
    DestCap -- "Matches link, peer, token_id,\nand live manager_type" --> DestToken["9. Expected destination token\nResolved by destination ITS for (axelar_chain, token_id)"]
```

## Symbol-Collision and Identity-Mismatch Cases

### Case 1: Symbol matches, contract identity does not
Two tokens on Stellar (or on the destination EVM chain) can share the same symbol (e.g. `USDC`), name, and decimals while having different issuers or contract addresses.

- **Detection**: `probe_token_manager(token, chain)` and `check_token_mapping(token, token_id, ...)` never read `symbol()` or `name()`.
- **Outcome**:
  - If the lookalike `token` was never mapped, the adapter returns `TokenNotMapped`.
  - If the lookalike `token` is checked against an existing `token_id` whose ITS registration points to the canonical contract, `its.registered_token_address(token_id) != token` triggers `RailTokenMismatch(registered)` (in `probe_token_manager`) or `TokenNotMapped` / `AlreadyConfigured` (in `map_token` / `check_token_mapping`).
  - Optional `expected_decimals` in `check_token_mapping` is only a secondary check after contract identity agrees.

### Case 2: Symbol matches, chain or peer identity does not
The same `token_id` and symbol (e.g. `USDC`) can exist on multiple chains (`sepolia`, `base-sepolia`, `ethereum`), or a chain link can be rotated to a new `axelar_chain` / `peer`.

- **Detection**: `DestinationCapabilityRecord` (`set_destination_capability`) binds `(chain, axelar_chain, peer, token_id, token_manager_type, capability)`.
- **Outcome**:
  - If a chain was relinked or its peer rotated (`link_chain` / `apply_peer_rotation`), the old capability record no longer matches the current `(axelar_chain, peer)` and `probe_token_manager` reports `CapabilityNotAdmitted`.
  - If `chain` points to the wrong `axelar_chain` or ITS does not trust `axelar_chain`, `its.is_trusted_chain(axelar_chain)` fails with `ChainNotTrusted`.
  - The expected destination token address is always determined by the destination chain's ITS deployment for `(axelar_chain, token_id)`, never by symbol lookup on the destination chain.

### Case 3: Inbound representation verification
On inbound delivery (`execute_with_interchain_token`), the adapter:
1. Resolves `source_chain` against linked chains (`axelar_chain` -> `chain`) and verifies `is_chain_enabled(chain)`.
2. Verifies `source_address` matches the linked `peer: BytesN<20>`.
3. Resolves `token_id` through the adapter's reverse mapping (`token_for(token_id)`), and cross-checks `its.registered_token_address(token_id) == token`.

A spoofed or wrong-chain token with a matching symbol cannot pass `source_address == link.peer` + `token_for(token_id) == registered_token_address(token_id)`.

## Operator Verification Sequence

1. Run `check_token_mapping(token, token_id, expected_decimals, expected_manager_type)` before `map_token` to list all mapping conflicts without mutating storage.
2. Run `probe_token_manager(token, chain)` to verify all 7 capability dimensions (`Token ID`, `Rail mapping`, `Manager type`, `Manager`, `Remote trust`, `Admission`, `Paid send`) and confirm `blockers` is empty.
3. Simulate `bridge_out_with_gas` and inspect `paid_dispatch_auth_spec` before submitting any transaction.
4. For post-dispatch evidence correlation, use `node script/stellar/reconcile-axelar.mjs` (see `docs/AXELAR_RECONCILIATION.md`).
