# Allbridge local rehearsal environment inputs

The Allbridge Soroban adapter (`soroban/crates/hyperion-adapter-allbridge/src/lib.rs`) is gated and does not claim live Allbridge activation. Local rehearsals run strictly offline against the Soroban test environment (`STELLAR_NETWORK=local`) and the local `MockBridge`, `MockMessenger`, and `MockPool` stand-ins.

## Input categories

Keep the three input classes separate so public diagnostics never leak secret material and sandbox settings are never mistaken for production rail configuration:

1. **Safe public addresses** (safe to print, log, and commit in fixtures):
   - `router`: local `HyperionRouter` contract address
   - `adapter`: local `AllbridgeAdapter` contract address
   - `bridge`, `messenger`, `pool`: local Allbridge stand-in contract addresses
   - `token`, `native`: local Stellar Asset Contract addresses for the bridged asset and native gas float
   - `treasury`, `user`, `recipient`: non-secret public test addresses

2. **Generated signer material** (ephemeral local-only; never committed or reused on public networks):
   - Validator Ed25519 `SigningKey`: generated in-memory for the local rehearsal session (`soroban/crates/hyperion-adapter-allbridge/src/test/rehearsal.rs`)
   - Only the derived 32-byte public verifying key (`validator_pk`) is registered on the adapter via `set_validator`

3. **Provider-specific sandbox settings** (local rail stand-in parameters):
   - `STELLAR_CHAIN_ID`: `7`
   - `ETH_CHAIN_ID`: `2` (and `BASE_CHAIN_ID = 4` in `test/setup.rs`)
   - `can_swap`: `true` on `MockBridge`
   - `gas_float`: native asset balance pre-funded on the bridge/adapter for relay fees
   - `validator_epoch`: signed epoch `1` (domain-separated `HYPERION_ALLBRIDGE_VALIDATOR_V2` envelope; `legacy_attestation_deadline = 0`)

## Per-stage monotonic timing

The local rehearsal (`local_rehearsal_reports_per_stage_monotonic_timing_without_network_latency_assertions` in `soroban/crates/hyperion-adapter-allbridge/src/test/rehearsal.rs`) measures three stages separately using `std::time::Instant`:

- `fixture_setup`
- `local_simulation`
- `evidence_validation`

It reports each stage duration independently in `ALLBRIDGE_REHEARSAL_REPORT` and avoids any assertions about real network delivery latency.

## No-signing environment inventory example

To inspect the expected rehearsal environment inventory without generating or using any signing keys:

```sh
STELLAR_NETWORK=local node -e '
const inventory = {
  mode: "no-signing-inventory",
  network: process.env.STELLAR_NETWORK || "local",
  safePublicAddresses: ["router", "adapter", "bridge", "messenger", "pool", "token", "native", "treasury"],
  generatedSignerMaterial: ["ephemeral-ed25519-validator-keypair (not generated in inventory mode)"],
  providerSandboxSettings: {
    stellarChainId: 7,
    ethereumChainId: 2,
    canSwap: true,
    gasFloatAsset: "native",
    legacyAttestationDeadline: 0
  }
};
console.log(JSON.stringify(inventory, null, 2));
'
```

The matching Rust regression check in `soroban/crates/hyperion-adapter-allbridge/src/test/rehearsal.rs` (`no_signing_environment_inventory_prints_expected_inputs_without_signing`) verifies the same inventory separation without performing any signing.
