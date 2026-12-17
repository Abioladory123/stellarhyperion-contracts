# Allbridge Local Fixture Route Coverage

`script/stellar/allbridge-route-coverage.mjs` generates a read-only coverage report from the local Allbridge rehearsal fixtures in `soroban/crates/hyperion-adapter-allbridge/` and `script/stellar/test/fixtures/allbridge-development-only.json`.

```sh
node script/stellar/allbridge-route-coverage.mjs --format json
node script/stellar/allbridge-route-coverage.mjs --format markdown
```

## What the report establishes

- **Test adapters**: lists `AllbridgeAdapter` (wired to real `HyperionRouter`), stand-in rail contracts (`MockBridge`, `MockMessenger`, `MockPool`), and the offline `allbridge-development-only-manifest` fixture.
- **Mint and custody paths**: marks outbound router-to-adapter custody + `MockPool` sale and inbound validator-attested shortfall custody settlement as `simulated`, while explicitly marking adapter-side token minting, live Allbridge Core pool liquidity/relayer execution, and EVM Allbridge payout as `unsimulated`.
- **Destinations**: distinguishes simulated rehearsal lanes (`ethereum` chain id `1`, `base` chain id `9`) from negative-test/refused lanes (`nowhere` chain id `42`, `stellar` self-chain id `7`) and unsimulated production destinations (`arbitrum`, `optimism`, `polygon`, `solana`, `bsc`, `avalanche`).
- **Non-activation guarantee**: every report sets `rehearsalOnly: true` and `liveActivationAdvertised: false`, and cross-checks `deployments/stellar-testnet-phase1.json` to confirm that the active deployment remains Stellar Testnet outbound ITS/CCTP.
