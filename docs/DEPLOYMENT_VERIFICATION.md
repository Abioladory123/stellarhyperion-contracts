# Deployment Verification

`script/stellar/verify-registry.mjs` compares a recorded read-only snapshot against an exact local Git commit of `packages/protocol/src` and emits a machine-readable JSON report (or a bounded PR diff summary).

All examples below use only local fixture data under `script/stellar/test/fixtures/verify-registry/` and the local Git repository.

## Exit Codes

| Exit code | Meaning | `stdout` | `stderr` |
| --- | --- | --- | --- |
| `0` | Verified and runtime-ready (`healthy: true`, `identityConsistent: true`, `runtimeReady: true`, `active: true`) | JSON report (or diff summary with `--format diff`) | Empty |
| `1` | Verification completed, but the deployment is not runtime-ready (`healthy: false`): `drift`, `unknown` (unsupported/unavailable check), `inferred` (unconfirmed provenance), or inactive/disabled deployment (`active: false`) | JSON report (or diff summary with `--format diff`) | Empty |
| `2` | Fatal input, dependency, or identity-mismatch error (e.g. missing/unresolvable `--revision`, missing snapshot file, invalid JSON, `live.network !== --network`, ambiguous token identity, or missing `typescript` dependency) | Empty | `verify-registry: <message>` |

## Machine-Readable Output

### Standard JSON Report (`--format json`, default)

```json
{
  "registryRevision": "git:<40-hex-commit>",
  "registrySourceSha256": "<64-hex-sha256>",
  "evidenceOrigin": "recorded-read-only-observations",
  "network": "stellar-testnet",
  "deploymentStatus": "active",
  "active": true,
  "identityConsistent": true,
  "runtimeReady": true,
  "results": [
    {
      "field": "network.passphrase",
      "state": "verified",
      "live": "Test SDF Network ; September 2015",
      "expected": "Test SDF Network ; September 2015",
      "provenance": { "confirmed": true, "source": "selected protocol chain registry" }
    }
  ],
  "counts": {
    "verified": 11,
    "inferred": 0,
    "unknown": 0,
    "drift": 0
  },
  "healthy": true
}
```

Field states in `results`:
- `verified`: observed value matches the selected registry and provenance is confirmed.
- `inferred`: observed value matches, but registry provenance is unconfirmed (`confirmed: false`).
- `unknown`: observed value is missing or marked `{ "status": "unavailable" }` (unsupported/unavailable check).
- `drift`: observed value disagrees with the selected registry.

Identity consistency vs. runtime readiness:
- `identityConsistent` is `true` when `results.length > 0` and every field is `verified`.
- `runtimeReady` (and `healthy`) is `true` only when `active === true` and `identityConsistent === true`.
- An intentionally disabled deployment entry (`lifecycle.status: "disabled"` or `disabled: true`) with valid metadata reports `identityConsistent: true`, `active: false`, `runtimeReady: false`, and exits `1`.

### Bounded PR Diff and Structured JSON Attachment (`--format diff`, `--summary-out`, `--json-out`)

Use `--format diff` to emit a bounded human-readable Markdown summary grouping public changed field paths by network identity and skipping unchanged records. Pass `--json-out` to write the structured JSON attachment separately:

```sh
REVISION="git:$(git rev-parse HEAD)"
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/unsupported-snapshot.json \
  --network stellar-testnet \
  --revision "$REVISION" \
  --format diff \
  --summary-out /tmp/verify-summary.md \
  --json-out /tmp/verify-diff.json
```

## Automation Examples (Local Fixtures Only)

Set `REVISION` once from your local checkout:

```sh
REVISION="git:$(git rev-parse HEAD)"
```

### 1. Success (Exit Code `0`)

```sh
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/healthy-snapshot.json \
  --network stellar-testnet \
  --revision "$REVISION" > /tmp/verify-success.json
echo "exit=$?"
node -e '
const r = JSON.parse(require("fs").readFileSync("/tmp/verify-success.json", "utf8"));
if (!r.healthy || !r.identityConsistent || !r.runtimeReady) process.exit(1);
console.log("verified:", r.counts.verified, "network:", r.network);
'
```

### 2. Unsupported Checks (Exit Code `1`)

When a snapshot marks provider fields as `{ "status": "unavailable" }` (or when a deployment fixture is intentionally disabled), verification exits `1` and reports `unknown` counts or `active: false` in JSON:

```sh
set +e
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/unsupported-snapshot.json \
  --network stellar-testnet \
  --revision "$REVISION" > /tmp/verify-unsupported.json
STATUS=$?
set -e
echo "exit=$STATUS" # 1
node -e '
const r = JSON.parse(require("fs").readFileSync("/tmp/verify-unsupported.json", "utf8"));
console.log({ healthy: r.healthy, unknown: r.counts.unknown, runtimeReady: r.runtimeReady });
'
```

Disabled deployment fixture (`identityConsistent: true`, `runtimeReady: false`, exit `1`):

```sh
set +e
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/disabled-deployment.json \
  --network stellar-testnet \
  --revision "$REVISION" > /tmp/verify-disabled.json
STATUS=$?
set -e
echo "exit=$STATUS" # 1
node -e '
const r = JSON.parse(require("fs").readFileSync("/tmp/verify-disabled.json", "utf8"));
console.log({
  deploymentStatus: r.deploymentStatus,
  identityConsistent: r.identityConsistent,
  runtimeReady: r.runtimeReady,
  healthy: r.healthy,
});
'
```

### 3. Dependency Failure (Exit Code `2`)

An unresolvable `--revision` commit (or missing snapshot file / missing compiler) fails closed with exit code `2` and writes only to `stderr`:

```sh
set +e
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/healthy-snapshot.json \
  --network stellar-testnet \
  --revision git:0000000000000000000000000000000000000000
STATUS=$?
set -e
echo "exit=$STATUS" # 2
```

### 4. Mismatched Identity (Exit Code `2`)

When the snapshot's `network` does not match `--network`, verification rejects the mismatched identity with exit code `2`:

```sh
set +e
node script/stellar/verify-registry.mjs \
  --live script/stellar/test/fixtures/verify-registry/mismatched-identity-snapshot.json \
  --network stellar-testnet \
  --revision "$REVISION"
STATUS=$?
set -e
echo "exit=$STATUS" # 2
```
