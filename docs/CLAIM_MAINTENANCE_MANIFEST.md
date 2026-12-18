# Claim maintenance manifest

A manifest describes what an operator proposes to inspect before any maintenance transaction is
built. It names the deployment, the key classes, the claim ids and the fixture ledger. It is data
only: it carries no signature, secret or transaction authorization, and reading it never submits
anything.

Validator: `script/stellar/claim-maintenance-manifest.mjs` (`validateManifest`).
Fixture: `script/stellar/fixtures/claim-maintenance-manifest.json`.

## Format (schema version 1)

```json
{
  "schema": "hyperion.claim-maintenance-manifest",
  "version": 1,
  "deployment": "local-fixture",
  "fixtureLedger": 100000,
  "inspect": [
    { "keyClass": "Claim", "ids": [1, 2, 3] },
    { "keyClass": "ClaimProvenance", "ids": [2, 3] }
  ]
}
```

| Field           | Rule                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| `schema`        | Must equal `hyperion.claim-maintenance-manifest`.                            |
| `version`       | Must be a supported schema version; only `1` today. Others are refused.      |
| `deployment`    | Explicit lowercase deployment name; never inferred from the environment.     |
| `fixtureLedger` | Positive ledger sequence the fixture was captured at.                        |
| `inspect`       | One entry per key class (`Claim`, `ClaimProvenance`, `ClaimSettledAt`).      |
| `ids`           | 1 to 32 distinct positive claim ids, matching the router's maintenance batch. |

Unknown top-level fields are rejected rather than ignored, so a future field cannot be silently
dropped by an older reader.

## Not authorization

The validator refuses `auth`, `signature`, `secret`, `seed`, `sourceAccount` and `xdr` fields. A
manifest says what to look at; whoever builds a transaction from it must still authorize that
transaction separately, and a manifest never substitutes for that approval.
