# Allbridge Evidence Fields Catalog

Allbridge remains a **development-only, gated** adapter and is not part of the active Stellar Testnet deployment (which remains outbound Axelar ITS and Circle CCTP). This document catalogs the simulated and off-chain evidence fields used by Allbridge inspection and activation tooling, identifies the originating component for each field, and distinguishes reconstructed development examples from real acceptance evidence.

## Originating Components

Allbridge evidence spans three distinct components:

1. **Router** (`soroban/crates/hyperion-router/src/lib.rs`) — authoritative on-chain claim and provenance records read via `audit_claim(id)` and `get_claim_provenance(id)`.
2. **Development Adapter** (`soroban/crates/hyperion-adapter-allbridge/src/lib.rs`, `types.rs`) — computes consistency views (`audit_inbound`, `reconcile_outbound`, `revalidate_asset`) without mutating state or extending TTLs.
3. **Fixture / Caller-Supplied Provider** (`InboundProviderEvidence`, `ProviderStatus`, and off-chain manifests such as `script/stellar/test/fixtures/allbridge-development-only.json` evaluated by `script/stellar/check-allbridge-activation.mjs`) — unauthenticated inputs supplied by a caller or test fixture.

---

## 1. On-Chain / Simulated View Fields (`audit_inbound` & `reconcile_outbound`)

### `InboundAuditReport` (`soroban/crates/hyperion-adapter-allbridge/src/types.rs`)

Produced by `AllbridgeAdapter::audit_inbound(env, request: InboundAuditRequest)` in `soroban/crates/hyperion-adapter-allbridge/src/lib.rs`:

| Field | Originating Component | How It Is Produced / What It Means |
| --- | --- | --- |
| `message_id` | Development Adapter | Derived deterministically from `InboundIntent` (`amount`, `recipient`, `source_chain_id`, `STELLAR_CHAIN_ID`, `receive_token`, `nonce`) via `rail::hash_message`. |
| `signature_valid` | Development Adapter | Set to `true` only after `env.crypto().ed25519_verify` succeeds against `active_validator(&env)` and `rail::validator_attestation_digest`. |
| `provider_evidence_present` | Development Adapter (from Fixture / Caller Provider) | `true` when `request.provider_evidence` is `ProviderEvidence::Present(_)`. |
| `provider_matches_intent` | Development Adapter (comparing Fixture / Caller Provider vs. `InboundIntent`) | `true` when caller-supplied `InboundProviderEvidence` (`amount`, `recipient`, `source_chain_id`, `destination_chain_id`, `receive_token`, `nonce`, `message_id`) matches the signed intent and `STELLAR_CHAIN_ID`. |
| `payout_record_present` | Router (`audit_claim`) via Development Adapter | `true` when `RouterAuditClient::audit_claim(&claim_id)` returns `Some(AuditClaim)` (reads without extending claim TTL). |
| `payout_provenance_present` | Router (`get_claim_provenance`) via Development Adapter | `true` when `RouterAuditClient::get_claim_provenance(&claim_id)` returns `Some(AuditClaimProvenance)`. |
| `payout_matches_intent` | Router (`AuditClaim` + `AuditClaimProvenance`) compared by Development Adapter | `true` when `AuditClaim` (`id`, `route == RouteKind::Allbridge`, `recipient`, `token`, `amount`, `source_chain`, `source_nonce`) and `AuditClaimProvenance` (`route == RouteKind::Allbridge`, `source_chain`, `message_id`) match `intent` and `message_id`. |
| `payout_settled` | Router (`AuditClaim.settled`) | Reflects whether the router's stored `AuditClaim` is marked `settled`. |
| `verified` | Development Adapter | Consistency conjunction (`provider_evidence_present && provider_matches_intent && payout_record_present && payout_matches_intent && payout_settled`). **Does not** independently authenticate provider records or validator authority. |
| `unresolved_trust_assumption` | Development Adapter | Always `true`: configured-validator trust and caller-supplied provider evidence remain unresolved by the contract. |

### `InboundProviderEvidence` & `ProviderStatus` (Fixture / Caller-Supplied Provider)

| Type / Field | Originating Component | Notes |
| --- | --- | --- |
| `InboundProviderEvidence` (`amount`, `recipient`, `source_chain_id`, `destination_chain_id`, `receive_token`, `nonce`, `message_id`) | Fixture / Caller-Supplied Provider | Passed inside `InboundAuditRequest.provider_evidence`. Never independently authenticated by `AllbridgeAdapter`. |
| `ProviderStatus` (`Unknown`, `Submitted`, `Failed`, `Unsupported`) | Fixture / Caller-Supplied Provider | Passed to `AllbridgeAdapter::reconcile_outbound(nonce, status)`. Reflected only as advisory `reason` (`1..=4`) in `RecoveryDecision`. |

### `RecoveryDecision` (`soroban/crates/hyperion-adapter-allbridge/src/types.rs`)

Produced by `AllbridgeAdapter::reconcile_outbound(env, nonce, status)`:

| Field | Originating Component | Notes |
| --- | --- | --- |
| `nonce`, `record` (`OutboundRecord`: `nonce`, `token`, `amount`, `destination_chain`, `destination`, `receive_token`) | Development Adapter | Read from adapter storage (`storage::outbound(&env, nonce)`). |
| `retry_allowed`, `recovery_supported`, `provider_identity_available` | Development Adapter | Always `false`. The post-pool vUSD wire digest cannot be derived from source token amounts alone. |
| `reason` | Development Adapter (reflecting Caller `ProviderStatus`) | Advisory numeric code (`1` for `Failed`, `2` for `Unknown`, `3` for `Submitted`, `4` for `Unsupported`), not a verified provider outcome. |

---

## 2. Off-Chain Activation Manifest Fields (`check-allbridge-activation.mjs`)

Evaluated read-only by `node script/stellar/check-allbridge-activation.mjs <candidate.json> --trusted-key <acceptor-public-key.pem> --acceptor-id <id>`:

| Section / Fields | Originating Component | Purpose |
| --- | --- | --- |
| `candidate` (`rail`, `sourceNetwork`, `direction`, `destination`, `allbridgeChainId`, `localToken`, `receiveToken`) | Off-chain Candidate Manifest | Identifies the target Allbridge lane (`rail == "allbridge"`, valid non-Stellar `u32` `allbridgeChainId`). |
| `evidence.authorization` (`routerAddress`, `adminAddress`, `dispatchAuthority`, `status`, `developmentOnly`, `references`, `verifiedBy`, `checkedAt`, `expiresAt`) | Router / Admin Configuration Evidence | Records dispatch authority and whether evidence is `development-only` or independently `verified`. |
| `evidence.pool` (`poolAddress`, `token`, ...) | Fixture / Rail Pool Evidence | Identifies the local Allbridge pool and token. |
| `evidence.liquidity` (`amountAtomic`, `token`, ...) | Fixture / Rail Liquidity Evidence | Exact atomic integer string (e.g., `"9007199254740993"`) preserving >53-bit precision. |
| `evidence.validator` (`trustModel`, `validatorPublicKey`, `authority`, ...) | Development Adapter / Validator Evidence | Must identify `"configured-validator"` trust separately from Circle CCTP and Axelar assurances. |
| `evidence.railValidation` (`scope`, `verifiedBy`, ...) | Independent Reviewer Evidence | `verifiedBy` must differ from `signedAcceptance.signer`. |
| `signedAcceptance` (`signer`, `signedAt`, `signatureBase64`) | Out-of-band Release Acceptor | Canonical Ed25519 signature over `acceptancePayload(manifest)`. |

---

## 3. Reconstructed Examples vs. Real Acceptance Evidence

| Characteristic | Reconstructed / Development-Only Example | Real Acceptance Evidence |
| --- | --- | --- |
| **Example artifact** | `script/stellar/test/fixtures/allbridge-development-only.json`, unit-test `InboundAuditRequest` / `ProviderStatus` vectors | Independently verified candidate manifest signed out-of-band by a release approver |
| **Status / Flags** | `status: "development-only"` or `developmentOnly: true` (e.g., `evidence.authorization` in `allbridge-development-only.json`) | Every proof (`authorization`, `pool`, `liquidity`, `validator`, `railValidation`) has `status: "verified"` and `developmentOnly` is not `true` |
| **References & Verifiers** | Synthetic `fixture:*` references, `verifiedBy: "fixture"`, placeholder addresses (`fixture-router`, `fixture-pool`, `fixture-authority`) | Verifiable, non-empty primary references, non-expired `checkedAt` / `expiresAt`, and `railValidation.verifiedBy !== signedAcceptance.signer` |
| **Acceptance Signature** | Absent or unsigned; `check-allbridge-activation.mjs` returns `ready: false`, `decision: "blocked"` | Valid 64-byte canonical Ed25519 `signatureBase64` verified against an out-of-band `--trusted-key` PEM |
| **Operational Effect** | Exercises offline tooling and regression tests only | `check-allbridge-activation.mjs` remains read-only (`effects.routeEnabled: false`, `effects.transactionSubmitted: false`); even `ready: true` (`evidence-ready-for-independent-approval`) does not activate Allbridge or override the active Stellar Testnet ITS/CCTP deployment |
