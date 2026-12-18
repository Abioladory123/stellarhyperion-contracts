# Amount rounding and retained-remainder grid

Hyperion converts and fees token amounts in exact unsigned integer base units (`bigint` in
`@hyperion/protocol`, `i128` / `u128` in Soroban, and `uint256` in EVM). Every precision change
and fee calculation rounds **down** toward zero, never up, so the protocol never promises a
destination unit that was not funded on the source chain.

## Arithmetic rules

- **Narrowing (`from > to`):** Let `divisor = 10^(from - to)`. `convertDecimals(amount, from, to)`
  returns `converted = amount / divisor` (floor division) and `dust = amount % divisor` in source
  base units. `floorToRepresentable(amount, from, to)` returns `amount - dust`, so
  `floorToRepresentable + dust === amount` always holds. `convertDecimalsExact` throws
  `AmountNotRepresentable` whenever `dust !== 0`.
- **Equal precision (`from === to`):** `converted = amount`, `dust = 0`, and
  `floorToRepresentable = amount`.
- **Widening (`from < to`):** Let `factor = 10^(to - from)`. `convertDecimals` returns
  `converted = amount * factor` and `dust = 0`, or throws `DecimalOverflow` when the product
  exceeds `2^256 - 1` (`uint256` max).
- **Retained remainder (`dust`):** Dust is returned explicitly in source base units rather than
  swallowed or rounded up. Callers either floor the debit to `floorToRepresentable` so the sender
  keeps the remainder on the source chain, or reject the transfer when exact representability is
  required.
- **Outbound fee (`applyFee`):** Given `feeBps` in `0..=100` (0% to 1%, denominator `10000`),
  `fee = (gross * feeBps) / 10000` (floor division) and `net = gross - fee`. `applyFee` rejects
  `gross === 0` and `net === 0` with `InvalidAmount`. When converting the post-fee `net` amount
  across a narrowing hop, `fee + floorToRepresentable(net) + dust === gross` holds.

## Precision scope

`@hyperion/protocol` supports decimal precisions in `0..=38` (`MAX_DECIMALS = 38`). The registry
currently lists 6-decimal (EVM USDC) and 7-decimal (Stellar) assets. The grid below covers those
pairs, same-precision identities (`6 -> 6`, `7 -> 7`), standard 18-decimal ERC-20 pairs
(`18 -> 6`, `18 -> 7`, `6 -> 18`, `7 -> 18`), and the library boundary directions
(`38 -> 0`, `0 -> 38`). Active deployment remains Stellar Testnet outbound ITS/CCTP; other chain
directions are reference arithmetic only until independently validated.

## Tested fixture grid

Both tables below are rendered directly from `packages/protocol/test/amount-rounding-fixture.ts`
and checked byte-for-byte against this file by `packages/protocol/test/amount-rounding-grid.test.ts`
when running `cd packages/protocol && npm run test`. Do not hand-edit the generated block between
the marker comments; update the fixture and regenerate instead.

<!-- BEGIN GENERATED GRID -->
### Decimal conversion and flooring

| Direction | Case | Source (base units) | Source (decimal) | `converted` (dest units) | `dust` (source units) | `floorToRepresentable` (source units) | `convertDecimalsExact` | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 7 -> 6 (Stellar to EVM) | `below-minimum` | `1` | `0.0000001` | `0` | `1` | `0` | `AmountNotRepresentable` | Single stroop cannot cross; floors to 0 and keeps 1 stroop as dust |
| 7 -> 6 (Stellar to EVM) | `below-minimum` | `9` | `0.0000009` | `0` | `9` | `0` | `AmountNotRepresentable` | Largest sub-quantum amount floors to 0 (never rounds up to 1) |
| 7 -> 6 (Stellar to EVM) | `exact` | `10` | `0.000001` | `1` | `0` | `10` | `1` | Smallest exact crossing unit (1 micro-USDC) |
| 7 -> 6 (Stellar to EVM) | `exact` | `10000000` | `1` | `1000000` | `0` | `10000000` | `1000000` | One whole USDC |
| 7 -> 6 (Stellar to EVM) | `remainder-producing` | `11` | `0.0000011` | `1` | `1` | `10` | `AmountNotRepresentable` | One micro-USDC crosses; 1 stroop remains on source |
| 7 -> 6 (Stellar to EVM) | `remainder-producing` | `10000001` | `1.0000001` | `1000000` | `1` | `10000000` | `AmountNotRepresentable` | One USDC plus 1 stroop dust |
| 7 -> 6 (Stellar to EVM) | `remainder-producing` | `19999999` | `1.9999999` | `1999999` | `9` | `19999990` | `AmountNotRepresentable` | Retains 9 stroops instead of rounding up to 2_000_000 |
| 6 -> 7 (EVM to Stellar) | `below-minimum` | `0` | `0` | `0` | `0` | `0` | `0` | Zero converts to 0 with no dust; routers reject 0 as below minimum |
| 6 -> 7 (EVM to Stellar) | `exact` | `1` | `0.000001` | `10` | `0` | `1` | `10` | Smallest EVM unit scales cleanly to 10 stroops |
| 6 -> 7 (EVM to Stellar) | `exact` | `1000000` | `1` | `10000000` | `0` | `1000000` | `10000000` | One whole USDC |
| 6 -> 7 (EVM to Stellar) | `no-remainder` | `1234567` | `1.234567` | `12345670` | `0` | `1234567` | `12345670` | Widening never produces decimal dust |
| 6 -> 7 (EVM to Stellar) | `overflow` | `11579208923731619542357098500868790785326998466564056403945758400791312963994` | `11579208923731619542357098500868790785326998466564056403945758400791312.963994` | `DecimalOverflow` | — | `11579208923731619542357098500868790785326998466564056403945758400791312963994` | `DecimalOverflow` | First value whose x10 product exceeds uint256 max |
| 6 -> 6 (same precision) | `below-minimum` | `0` | `0` | `0` | `0` | `0` | `0` | Identity; zero is rejected by routers/applyFee |
| 6 -> 6 (same precision) | `exact` | `1` | `0.000001` | `1` | `0` | `1` | `1` | Identity; every positive unit survives unchanged |
| 6 -> 6 (same precision) | `no-remainder` | `1234567` | `1.234567` | `1234567` | `0` | `1234567` | `1234567` | Equal precision never produces decimal dust |
| 7 -> 7 (same precision) | `below-minimum` | `0` | `0` | `0` | `0` | `0` | `0` | Identity; zero is rejected by routers/applyFee |
| 7 -> 7 (same precision) | `exact` | `10000000` | `1` | `10000000` | `0` | `10000000` | `10000000` | Identity; one whole 7-decimal unit |
| 7 -> 7 (same precision) | `no-remainder` | `12345678` | `1.2345678` | `12345678` | `0` | `12345678` | `12345678` | Equal precision never produces decimal dust |
| 18 -> 6 (ERC-20 to 6-dec) | `below-minimum` | `999999999999` | `0.000000999999999999` | `0` | `999999999999` | `0` | `AmountNotRepresentable` | 10^12 - 1 wei floors to 0 |
| 18 -> 6 (ERC-20 to 6-dec) | `exact` | `1000000000000` | `0.000001` | `1` | `0` | `1000000000000` | `1` | Exact 10^12 wei quantum equals 1 destination base unit |
| 18 -> 6 (ERC-20 to 6-dec) | `remainder-producing` | `1000000000000000001` | `1.000000000000000001` | `1000000` | `1` | `1000000000000000000` | `AmountNotRepresentable` | 1 token + 1 wei leaves 1 wei retained as dust |
| 18 -> 7 (ERC-20 to Stellar) | `below-minimum` | `99999999999` | `0.000000099999999999` | `0` | `99999999999` | `0` | `AmountNotRepresentable` | 10^11 - 1 wei floors to 0 stroops |
| 18 -> 7 (ERC-20 to Stellar) | `exact` | `100000000000` | `0.0000001` | `1` | `0` | `100000000000` | `1` | Exact 10^11 wei quantum equals 1 stroop |
| 18 -> 7 (ERC-20 to Stellar) | `remainder-producing` | `1000000099999999999` | `1.000000099999999999` | `10000000` | `99999999999` | `1000000000000000000` | `AmountNotRepresentable` | 1 token + (10^11 - 1) wei retains all sub-stroop dust |
| 6 -> 18 (6-dec to ERC-20) | `exact` | `1` | `0.000001` | `1000000000000` | `0` | `1` | `1000000000000` | Scales by 10^12 with zero dust |
| 7 -> 18 (Stellar to ERC-20) | `exact` | `1` | `0.0000001` | `100000000000` | `0` | `1` | `100000000000` | Scales by 10^11 with zero dust |
| 38 -> 0 (max narrowing) | `below-minimum` | `99999999999999999999999999999999999999` | `0.99999999999999999999999999999999999999` | `0` | `99999999999999999999999999999999999999` | `0` | `AmountNotRepresentable` | 10^38 - 1 floors to 0 |
| 38 -> 0 (max narrowing) | `exact` | `100000000000000000000000000000000000000` | `1` | `1` | `0` | `100000000000000000000000000000000000000` | `1` | Exact 10^38 quantum |
| 38 -> 0 (max narrowing) | `remainder-producing` | `100000000000000000000000000000000000042` | `1.00000000000000000000000000000000000042` | `1` | `42` | `100000000000000000000000000000000000000` | `AmountNotRepresentable` | Retains 42 source base units |
| 0 -> 38 (max widening) | `exact` | `1` | `1` | `100000000000000000000000000000000000000` | `0` | `1` | `100000000000000000000000000000000000000` | Scales by 10^38 with zero dust |
| 0 -> 38 (max widening) | `overflow` | `1157920892373161954235709850086879078533` | `1157920892373161954235709850086879078533` | `DecimalOverflow` | — | `1157920892373161954235709850086879078533` | `DecimalOverflow` | First integer whose x10^38 product exceeds uint256 max |

### Outbound fee plus decimal conversion

| Direction | Fee (bps) | Case | Gross (source) | `fee` (source) | `net` before floor (source) | `floorToRepresentable` (source) | `dust` retained (source) | `converted` (dest) | Notes |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 7 -> 6 | `30` | `below-minimum` | `9` | `0` | `9` | `0` | `9` | `0` | Fee rounds down to 0, then 9 stroops fall below 1 micro-USDC |
| 7 -> 6 | `30` | `exact` | `10` | `0` | `10` | `10` | `0` | `1` | Sub-unit fee rounds down to 0; full 10 stroops cross as 1 micro-USDC |
| 7 -> 6 | `30` | `exact` | `10000000` | `30000` | `9970000` | `9970000` | `0` | `997000` | 1 USDC at 30 bps produces an exact fee and zero dust |
| 7 -> 6 | `30` | `remainder-producing` | `10001000` | `30003` | `9970997` | `9970990` | `7` | `997099` | Even an exact 1000-stroop gross yields a 30_003 fee leaving 7 stroops of dust |
| 7 -> 6 | `100` | `remainder-producing` | `100` | `1` | `99` | `90` | `9` | `9` | 1% cap fee leaves 99 stroops; 9 stroops retained instead of rounding up |
| 6 -> 7 | `30` | `exact` | `1` | `0` | `1` | `1` | `0` | `10` | Fee floors to 0; widening never introduces dust |
| 6 -> 7 | `30` | `exact` | `1000001` | `3000` | `997001` | `997001` | `0` | `9970010` | Fee 3000.003 floors to 3000; widened net is exact |
| 18 -> 6 | `30` | `remainder-producing` | `1000000000000` | `3000000000` | `997000000000` | `0` | `997000000000` | `0` | Exact 1-micro-USDC gross drops below 1 micro-USDC after the 30 bps fee |
<!-- END GENERATED GRID -->
