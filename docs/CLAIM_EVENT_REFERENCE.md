# Soroban claim event to stored-state reference

This page maps the public `hyperion-router` claim events to the `PendingClaim` record they describe
(`soroban/crates/hyperion-router/src/events.rs`, `types.rs`). Every event has a `hyperion` first
topic so subscribers can filter server side.

| Event (topics after `hyperion`)  | Topics                      | Data parameters                                                                                               | Stored state it reflects                                              |
| -------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `park`                           | `recipient`, `token`        | `claim` (full `PendingClaim`)                                                                                 | `Claim(id)` created with `settled = false`; liability for token grows |
| `settled`                        | `recipient`                 | `amount`, `claim_id`, `settled_by`, `token`                                                                   | `Claim(id).settled = true`; liability for token shrinks               |
| `claim_failure_v1`               | `claim_id`                  | `outstanding_amount`, `reason`, `recipient`                                                                   | Failure sidecar for `claim_id`; `settled` stays `false`               |
| `claim_archived`                 | `recipient`, `token`        | `amount`, `archived_at`, `claim`, `claim_id`, `provenance`, `settled_at`, `source_nonce`                      | Live `Claim(id)` removed; `claim_history(id)` becomes `Archived(id)`  |

`claim_failure_v1` reasons: `1` unchanged payout refused, `2` custody short, `3` token or accounting
unavailable. `0` is never emitted; it means no retained failure.

## Facts that need a network read

Events alone do not establish these. Read them from the router (or from RPC) at a stated ledger:

- Whether a claim is still live: `audit_claim(id)` reads without extending TTL; `get_claim(id)`
  extends it. `claim_history(id)` distinguishes `Live`, `Archived` and `Unavailable`.
- Whether a token is solvent: `claim_liability(token)` returns `outstanding`, `custody`, `known` and
  `solvent`. `known = false` is not solvent.
- Whether the recipient can currently receive: `preview_claim_recipient(id)` is a diagnostic only.
- Full provenance (`route`, `source_chain`, `message_id`): `get_claim_provenance` view; absent for older
  claims (see `LEGACY_CLAIM_RECOVERY.md`).

## Local examples

Both examples use the `PendingClaim` fields `id`, `recipient`, `token`, `amount`, `route`,
`source_chain`, `source_nonce`, `created_at`, `settled`. Values are illustrative.

### Parked claim

The recipient's trustline is missing at delivery time, so the router parks 100 units.

```text
event   hyperion / park / R / T
data    claim = { id: 7, recipient: R, token: T, amount: 100, route: Cctp,
                  source_chain: "ethereum", source_nonce: 55, created_at: 1700000000,
                  settled: false }
state   Claim(7) exists, settled = false; claim_liability(T).outstanding grew by 100
```

### Settled claim

Anyone settles claim 7 after the trustline exists. Funds can only go to the stored recipient.

```text
event   hyperion / settled / R
data    amount = 100, claim_id = 7, settled_by = S, token = T
state   Claim(7).settled = true; claim_liability(T).outstanding fell by 100
        claim_history(7) = Live(7) until retention passes and archive_settled_claims archives it
```

A failed attempt through `settle_claims` instead leaves `settled = false` and emits
`claim_failure_v1` with the reason above.
