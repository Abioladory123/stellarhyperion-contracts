# Foundry EVM Source-Debit Reconciliation Example

This walkthrough demonstrates how to reconcile an EVM outbound transaction's receipt, provenance record, token balances, native provider payment, and flow-window consumption locally in Foundry without depending on live provider infrastructure or RPC endpoints.

> [!NOTE]
> The EVM router surface (`evm/src/HyperionRouter.sol`) remains `gated` in `testdata/capabilities/evm-router.cap`. The active deployment is Stellar Testnet outbound ITS/CCTP; local Foundry runs exercise the router against `MockERC20` and `MockRailAdapter`.

## 1. Local Fixture Parameters

Using the standard test fixture in `evm/test/Fixture.sol`:

| Parameter | Value | Atomic Units / Meaning |
| --- | --- | --- |
| `token` | `MockERC20` (`usdc`, 6 decimals) | `1e6` = 1.000000 USDC |
| `destinationDecimals` | `7` (`STELLAR_DECIMALS`) | Stellar asset precision |
| `route` | `RouteKind.Cctp` | Dispatched to `cctpRail` (`MockRailAdapter`) |
| `feeBps` | `10` (`FEE_BPS`) | `0.10%` protocol fee |
| `flowLimit` | `1_000_000e6` (`FLOW_LIMIT`) | `1,000,000.000000` USDC per `FLOW_WINDOW` (`1 hours`) |
| `requestedAmount` | `1000e6` | `1_000_000_000` atomic units |
| `providerPayment` | `0.5 ether` | `500_000_000_000_000_000` wei (`maxProviderBudget = 0.5 ether`) |

## 2. Pre-Flight Inspection (Local Views)

Before submitting the transaction, read-only router views compute the exact debit breakdown and verify no blocker exists:

1. **Blocker check:**
   ```solidity
   bytes4 blocker = router.explainOutbound(request, 0.5 ether, 0.5 ether);
   // Returns bytes4(0) when paused=false, flow/breaker allow, and adapter checkDispatch succeeds.
   ```
2. **Exact debit breakdown (`quoteV2`):**
   ```solidity
   RouteQuoteV2 memory q = router.quoteV2(
       RouteKind.Cctp, address(usdc), 1000e6, destination, 7
   );
   ```
   - `q.requestedAmount = 1_000_000_000`
   - `q.fee = 1_000_000` (`1000e6 * 10 / 10_000`)
   - `q.netAmount = 999_000_000` (`1000e6 - 1e6`; `floorToRepresentable` retains `0` dust because `6 <= 7`)
   - `q.retainedDust = 0`
   - `q.actualDebit = 1_000_000_000` (`q.fee + q.netAmount`)
   - `q.breakdownKnown = true`
3. **Flow-limit headroom before dispatch:**
   ```solidity
   uint256 flowBefore = router.flowAvailable(address(usdc), RouteKind.Cctp); // 1_000_000e6
   ```

## 3. Local Transaction Execution

`alice` approves `router` for `1000e6` USDC and submits a bounded outbound call:

```solidity
vm.deal(alice, 1 ether);
vm.prank(alice);
uint64 nonce = router.bridgeOutBounded{value: 0.5 ether}(request, 0.5 ether);
```

Inside `HyperionRouter._collectOutboundTokens` and `_announceOutbound`:

1. `router` pulls `plan.gross = 1_000_000_000` from `alice` and asserts exact sender/router balance deltas.
2. `router` transfers `plan.fee = 1_000_000` to `treasury` and asserts exact treasury delta.
3. `router` transfers `plan.net = 999_000_000` to `plan.adapterAddress` (`address(cctpRail)`) and asserts exact adapter delta and zero residual router ERC20 balance.
4. `router` calls `cctpRail.dispatch{value: 0.5 ether}(...)` and refunds any unspent native balance (`address(this).balance - balanceBefore`) back to `alice`.

## 4. Receipt and Balance Reconciliation

Reconcile the transaction offline/locally using the emitted `BridgeOut` event, `router.outboundRecord(nonce)`, `cctpRail.lastCall()`, and account balances:

### A. Protocol & Provider Receipt Alignment

Read `OutboundRecord memory rec = router.outboundRecord(nonce)` and `MockRailAdapter.Call memory railCall = cctpRail.lastCall()`:

- **Nonce & identity:** `rec.nonce == 1`, `rec.sender == alice`, `rec.route == RouteKind.Cctp`, `rec.adapter == address(cctpRail)`.
- **Exact protocol amounts:** `rec.grossAmount == 1_000_000_000`, `rec.fee == 1_000_000`, `rec.netAmount == 999_000_000`, and `rec.grossAmount == rec.fee + rec.netAmount`.
- **Provider handoff:** `railCall.token == address(usdc)`, `railCall.amount == rec.netAmount` (`999_000_000`), `railCall.nonce == rec.nonce`, `railCall.sender == rec.sender`, and `railCall.value == 500_000_000_000_000_000` wei.
- **Event parity:** The `BridgeOut` log carries the identical `(route, sender, nonce, token, grossAmount, fee, netAmount, destinationChain, destinationAddress, railRef)` tuple as `outboundRecord(nonce)`.

### B. Token, Native, and Flow-Window Conservation

Verify every balance and counter delta against the pre-transaction snapshot:

| Account / Counter | Expected Delta | Reconciled Value |
| --- | --- | --- |
| `usdc.balanceOf(alice)` | `-rec.grossAmount` | `-1_000_000_000` |
| `usdc.balanceOf(treasury)` | `+rec.fee` | `+1_000_000` |
| `usdc.balanceOf(address(cctpRail))` | `+rec.netAmount` | `+999_000_000` |
| `usdc.balanceOf(address(router))` | `0` | `0` |
| `alice.balance` (native) | `-(msg.value - refunded)` | `-0.5 ether` |
| `address(cctpRail).balance` (native) | `+(msg.value - refunded)` | `+0.5 ether` |
| `address(router).balance` (native) | `0` | `0` |
| `router.flowAvailable(usdc, Cctp)` | `-rec.netAmount` | `-999_000_000` (`999_001e6` remaining) |

Notice that `router.flowAvailable` decreases by `rec.netAmount` (`999e6`), not `rec.grossAmount` (`1000e6`), because the `1e6` protocol fee never leaves the source chain.

## 5. Related Foundry Tests

- `evm/test/unit/RouterOutbound.t.sol` (`test_cctp_success_conserves_every_token_balance`, `test_a_plain_transfer_charges_the_fee_and_sends_the_rest`, `test_destination_gas_reaches_the_rail`)
- `evm/test/unit/RouterProvenanceConservation.t.sol`
- `evm/test/unit/RouterQuote.t.sol`
