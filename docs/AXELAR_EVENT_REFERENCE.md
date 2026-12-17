# Soroban Axelar Adapter Event Reference

Generated from `soroban/crates/hyperion-adapter-axelar/src/events.rs`. Do not edit by hand; regenerate with:

```sh
node script/stellar/generate-axelar-event-reference.mjs --write
```

Soroban limits contract events to 4 topics (`topic[0]`..`topic[3]`). Every event from `hyperion-adapter-axelar` places `"hyperion"` at `topic[0]` and a rail-scoped event family tag at `topic[1]`.

## Summary Table

| Event | topic[0] | topic[1] | topic[2] | topic[3] | Required Data Fields |
| --- | --- | --- | --- | --- | --- |
| `Dispatched` | `"hyperion"` | `"axl_out"` | `token: Address` | `destination_chain: String` | `amount`, `token_id`, `axelar_chain`, `destination_address`, `token_manager_type`, `router_nonce` |
| `Received` | `"hyperion"` | `"axl_in"` | `token: Address` | `source_chain: String` | `amount`, `token_id`, `message_id`, `recipient`, `nonce`, `claim_id` |
| `Swept` | `"hyperion"` | `"axl_dust"` | `token: Address` | — | `amount`, `treasury`, `caller` |
| `LinkSet` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `axelar_chain`, `peer` |
| `TokenMapped` | `"hyperion"` | `"axl_cfg"` | `token: Address` | — | `token_id` |
| `DestinationCapabilitySet` | `"hyperion"` | `"axl_cfg"` | `chain: String` | `token_id: BytesN<32>` | `token_manager_type`, `capability` |
| `AdminChanged` | `"hyperion"` | `"axl_cfg"` | `old: Address` | `new: Address` | — |
| `PeerRotationQueued` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `current_peer`, `new_peer`, `eta` |
| `PeerRotated` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `old_peer`, `new_peer` |
| `PeerRotationCancelled` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `cancelled_peer` |
| `ChainStatusChanged` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `enabled` |
| `NoteVersionRequired` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | `version` |
| `LinkRemoved` | `"hyperion"` | `"axl_cfg"` | `chain: String` | — | — |

## Example Payloads

### `Dispatched`

Funds handed to ITS on the way out.

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_out"` (Symbol)
- `topic[2]`: `token` (`Address`, required)
- `topic[3]`: `destination_chain` (`String`, required)

**Data fields:**
- `amount` (`i128`, required)
- `token_id` (`BytesN<32>`, required)
- `axelar_chain` (`String`, required)
- `destination_address` (`Bytes`, required)
- `token_manager_type` (`TokenManagerType`, required)
- `note` (`Option<Bytes>`, optional)
- `router_nonce` (`u64`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_out",
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    "sepolia"
  ],
  "data": {
    "amount": "10000000",
    "token_id": "0x1111111111111111111111111111111111111111111111111111111111111111",
    "axelar_chain": "ethereum-sepolia",
    "destination_address": "0x01abababababababababababababababababababab000000000000002a",
    "token_manager_type": "LockUnlock",
    "note": "0x01abababababababababababababababababababab000000000000002a",
    "router_nonce": 42
  }
}
```

### `Received`

A transfer ITS delivered here, and that this adapter passed on to the router.

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_in"` (Symbol)
- `topic[2]`: `token` (`Address`, required)
- `topic[3]`: `source_chain` (`String`, required)

**Data fields:**
- `amount` (`i128`, required)
- `token_id` (`BytesN<32>`, required)
- `message_id` (`String`, required)
- `recipient` (`Address`, required)
- `nonce` (`u64`, required)
- `claim_id` (`u64`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_in",
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    "sepolia"
  ],
  "data": {
    "amount": "10000000",
    "token_id": "0x1111111111111111111111111111111111111111111111111111111111111111",
    "message_id": "0xaaaa1111-1",
    "recipient": "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA",
    "nonce": 42,
    "claim_id": 0
  }
}
```

### `Swept`

Leftovers moved out of the adapter and into the treasury.

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_dust"` (Symbol)
- `topic[2]`: `token` (`Address`, required)

**Data fields:**
- `amount` (`i128`, required)
- `treasury` (`Address`, required)
- `caller` (`Address`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_dust",
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
  ],
  "data": {
    "amount": "10000000",
    "treasury": "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA",
    "caller": "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA"
  }
}
```

### `LinkSet`

LinkSet event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `axelar_chain` (`String`, required)
- `peer` (`BytesN<20>`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "axelar_chain": "ethereum-sepolia",
    "peer": "0x2222222222222222222222222222222222222222"
  }
}
```

### `TokenMapped`

TokenMapped event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `token` (`Address`, required)

**Data fields:**
- `token_id` (`BytesN<32>`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
  ],
  "data": {
    "token_id": "0x1111111111111111111111111111111111111111111111111111111111111111"
  }
}
```

### `DestinationCapabilitySet`

DestinationCapabilitySet event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)
- `topic[3]`: `token_id` (`BytesN<32>`, required)

**Data fields:**
- `token_manager_type` (`TokenManagerType`, required)
- `capability` (`DestinationCapability`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia",
    "0x1111111111111111111111111111111111111111111111111111111111111111"
  ],
  "data": {
    "token_manager_type": "LockUnlock",
    "capability": "PaidIts"
  }
}
```

### `AdminChanged`

AdminChanged event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `old` (`Address`, required)
- `topic[3]`: `new` (`Address`, required)

**Data fields:**
- *(none)*

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "GDXRQQETEZHGRJTE3U7DYGIWGGYGMM6EAS5NWGPGN2WXFXZYZ6QZIANA"
  ],
  "data": {}
}
```

### `PeerRotationQueued`

PeerRotationQueued event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `current_peer` (`BytesN<20>`, required)
- `new_peer` (`BytesN<20>`, required)
- `eta` (`u64`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "current_peer": "0x2222222222222222222222222222222222222222",
    "new_peer": "0x2222222222222222222222222222222222222222",
    "eta": 1735689600
  }
}
```

### `PeerRotated`

PeerRotated event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `old_peer` (`BytesN<20>`, required)
- `new_peer` (`BytesN<20>`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "old_peer": "0x2222222222222222222222222222222222222222",
    "new_peer": "0x2222222222222222222222222222222222222222"
  }
}
```

### `PeerRotationCancelled`

PeerRotationCancelled event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `cancelled_peer` (`BytesN<20>`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "cancelled_peer": "0x2222222222222222222222222222222222222222"
  }
}
```

### `ChainStatusChanged`

ChainStatusChanged event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `enabled` (`bool`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "enabled": true
  }
}
```

### `NoteVersionRequired`

NoteVersionRequired event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- `version` (`u32`, required)

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {
    "version": 1
  }
}
```

### `LinkRemoved`

LinkRemoved event

**Numbered topics:**
- `topic[0]`: `"hyperion"` (Symbol)
- `topic[1]`: `"axl_cfg"` (Symbol)
- `topic[2]`: `chain` (`String`, required)

**Data fields:**
- *(none)*

```json
{
  "topics": [
    "hyperion",
    "axl_cfg",
    "sepolia"
  ],
  "data": {}
}
```
