//! Timelock follow-up regression fixtures (#373).
use super::setup::World;
use crate::{AdminAction, CancelReason, MIN_TIMELOCK_DELAY};
use hyperion_core::HyperionError;
use soroban_sdk::String;

#[test]
fn simultaneous_actions_have_independent_states_and_identifiers() {
    let w = World::bare();
    let fee = AdminAction::SetFeeBps(25);
    let window = AdminAction::SetFlowWindow(5_000);
    let fee_id = w.router().queue_action(&w.admin, &fee);
    let window_id = w.router().queue_action(&w.admin, &window);

    // Same ledger time, same schedule, but never the same identifier.
    assert_ne!(fee_id, window_id);
    let queued_fee = w.router().get_queued(&fee_id);
    let queued_window = w.router().get_queued(&window_id);
    assert_eq!(queued_fee.queued_at, queued_window.queued_at);
    assert_eq!(queued_fee.eta, queued_window.eta);
    assert_ne!(queued_fee.id, queued_window.id);

    // Cancelling one leaves the other queued with its own payload.
    w.router().cancel_action_with_reason(
        &w.guardian,
        &fee_id,
        &CancelReason::Superseded,
        &String::from_str(&w.env, "replaced"),
    );
    assert_eq!(
        w.router().try_get_queued(&fee_id),
        Err(Ok(HyperionError::TimelockNotQueued))
    );
    assert_eq!(w.router().get_queued(&window_id).action, window);

    // The survivor reaches its documented state; the cancelled one stays cancelled.
    w.advance_time(MIN_TIMELOCK_DELAY + 1);
    assert_eq!(
        w.router().try_execute_action(&w.admin, &fee_id),
        Err(Ok(HyperionError::TimelockNotQueued))
    );
    w.router().execute_action(&w.admin, &window_id);
    let cfg = w.router().get_config();
    assert_eq!(cfg.flow_window_ledgers, 5_000);
    assert_ne!(cfg.fee_bps, 25);
    assert_eq!(w.router().get_action_payload(&fee_id).action, fee);
    assert_eq!(w.router().get_action_payload(&window_id).action, window);
}
