# Protocol consumer archive update checklist

Use this checklist when updating or consuming the `@hyperion/protocol` SDK archive (`packages/protocol/`).

## 1. Package checks to rerun after an update

Run these checks from a clean repository state (`.github/workflows/protocol.yml` runs the same sequence):

1. **Build the EVM contracts** so `evm/out` is present for ABI generation and `parity.test.ts`:
   ```sh
   cd evm
   forge build --skip test --skip script
   ```
2. **Install dependencies inside `packages/protocol`** (do not use root `--prefix`, so `packages/protocol/.npmrc` is read):
   ```sh
   cd ../packages/protocol
   npm ci --ignore-scripts
   ```
3. **Run the full package check suite** (`fmt:check`, `lint`, `typecheck`, `vitest run`, `build`):
   ```sh
   npm run check
   ```
4. **Verify committed ABIs match the Foundry build**:
   ```sh
   npm run gen
   git diff --quiet -- src/abi
   test -z "$(git ls-files --others --exclude-standard -- src/abi)"
   ```
5. **Build and independently verify the release archive** (requires a clean git working tree):
   ```sh
   npm run release -- --out /tmp/hyperion-protocol.tgz
   npm run verify:archive -- /tmp/hyperion-protocol.tgz
   ```
   `verify:archive` cleans and rebuilds `packages/protocol`, compares every packaged file's SHA-256 against the archive, and smoke-tests isolated imports of `@hyperion/protocol` and `@hyperion/protocol/abi`.

## 2. Comparing release provenance

`npm run release` emits both `<archive>.tgz` and `<archive>.tgz.manifest.json` (`schemaVersion: 1`). Before accepting an updated archive:

- **`sourceRevision`**: Confirm it matches the full `git rev-parse HEAD` commit hash of the reviewed release commit.
- **`packageVersion`**: Confirm it matches `packages/protocol/package.json`.
- **`archiveSha256`**: Compare `manifest.archiveSha256` against `sha256sum <archive>.tgz` and the `archive sha256` printed by `npm run verify:archive`.
- **`toolchain`**: Check `manifest.toolchain.node` and `manifest.toolchain.npm` against the expected Node LTS / npm versions.
- **`files`**: Compare the sorted `{ path, sha256 }` entries if `verify:archive` reports `changed`, `missing`, or `extra` files.

## 3. Handling an unsupported capability without advertising it

Consumers must fail closed on unvalidated or unavailable capabilities instead of exposing them as usable routes or actions:

- **Gate unvalidated routes and surfaces**: Deployment capability records (`routeCapabilities` in `packages/protocol/src/deployments.ts`) mark routes as `"active"` or `"gated"`. Only advertise `"active"` capabilities (currently Stellar Testnet outbound ITS/CCTP); keep `"gated"` surfaces (such as EVM-source routes and Allbridge) hidden from user-facing route lists until independently validated.
- **Reject unknown revisions and malformed records**: `deployments.ts` rejects unknown `ROUTE_CAPABILITY_REVISION` values, unknown rails or recipient kinds, duplicate capability identities, and unknown token symbols. Do not catch and downgrade these errors into active defaults.
- **Respect planning and health blockers**: In `packages/protocol/src/route-health.ts` and `packages/protocol/src/quotes/`, `"unknown"`, `"degraded"`, and `"unavailable"` statuses (and `SnapshotStatus.Unavailable`, `Invalid`, `Future`, `Stale`) are conservative blockers. Surface `QuoteBlocker` / `rail-capability` diagnostics only as non-executable reasons when explaining why a route is blocked, never as an advertised option.
