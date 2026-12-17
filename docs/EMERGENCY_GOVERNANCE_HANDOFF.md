# Emergency governance handoff status template

Copy this template when authority over the Soroban router changes hands during an incident
(a new admin or guardian, a pause, a cancelled or requeued action). Fill every field from the
router's public views and audit events, never from memory, and publish it with the ledger
timestamp it was read at.

The timelock rules behind it live in `soroban/crates/hyperion-router/src/timelock.rs`:
the delay is between `MIN_TIMELOCK_DELAY` (3,600 s) and `MAX_TIMELOCK_DELAY` (2,592,000 s),
and a matured action stays executable for `GRACE_PERIOD` (604,800 s) before it must be requeued.

## Status

```text
Handoff status       : DRAFT | IN PROGRESS | COMPLETE
Router contract      : C...
Network              : testnet | mainnet
Read at (ledger/ts)  : <ledger sequence> / <unix seconds>
Prepared by          : <name or handle>
```

## 1. Public configuration (from `get_config`)

| Field | Value read now | Source |
|---|---|---|
| `admin` | G... | `get_config` |
| `guardian` | G... | `get_config` |
| `treasury` | G... | `get_config` |
| `fee_bps` | | `get_config` |
| `flow_window_ledgers` | | `get_config` |
| `timelock_delay` (s) | | `get_config` |
| `paused` | true / false | `is_paused` |

These are the values in effect **right now**. A queued `SetAdmin`, `SetGuardian` or
`SetTreasury` is not reflected here until its `execute_action` has succeeded.

## 2. Active pauses

| Scope | State | Set by | Evidence |
|---|---|---|---|
| Router (`paused`) | | | `paused` event / `is_paused` |
| Routes | enabled / disabled per route | | `is_route_enabled` |
| Adapters or rail receivers | | | `get_adapter`, `get_rail_receiver` |

Write "none" explicitly when nothing is paused. An empty cell is not a statement.

## 3. Pending actions

One row per queued action id, read with `get_queued(id)`.

| Id | Action | Queued at | ETA (earliest execution) | Expires at | State |
|---|---|---|---|---|---|
| | | | | | pending / ready / expired |

- Each action has its own id, schedule and state. Two actions queued at the same time are
  still independent: cancelling or executing one does not change the other.
- `pending` means `now < eta`; `ready` means `eta <= now <= expires_at`; `expired` means
  `now > expires_at` and the action has to be requeued.
- A cancelled or executed action no longer appears in `get_queued`. Its payload remains in
  `get_action_payload(id)`, but the stored payload does not say whether it was executed or
  cancelled. Take that from the versioned audit event for the id, and write "outcome unknown"
  if the event cannot be found.

## 4. Reading fallback state

Use these rules when the primary operator is unreachable or an RPC read fails.

1. Read `get_config` and the queue again at a recent ledger. If a read fails or the entry is
   archived, report the field as **unavailable**, not as its last known value.
2. Treat the on-chain `admin` and `guardian` as authoritative. A pending `SetAdmin` or
   `SetGuardian` does **not** mean the new authority exists yet: until it has executed, the
   current `admin` and `guardian` are the only authorities.
3. Do not state that a handoff is complete until the executed audit event for the action is
   observed and `get_config` shows the new address.
4. The guardian can cancel a queued action at any time; the admin alone can queue and execute
   one. A cancellation is final for that id, and a replacement needs a new action and a new
   full delay.
5. Never describe an action as "about to take effect" without its `eta`.

## 5. Open items and next update

```text
Open items       : <list or "none">
Next update at   : <time>
Contact          : <channel>
```
