//! Read views stay terminal after a governance cancellation (#371).
use super::setup::World;
use crate::{
    timelock::{self, ActionState},
    AdminAction,
};
use hyperion_core::HyperionError;
use soroban_sdk::testutils::Ledger;

#[test]
fn cancelled_action_never_looks_executable_after_its_original_ready_time() {
    let w = World::bare();
    let action = AdminAction::SetFeeBps(25);
    let id = w.router().queue_action(&w.admin, &action);
    let queued = w.router().get_queued(&id);
    let fee_before = w.router().get_config().fee_bps;
    let state = || {
        w.env
            .as_contract(&w.router_id, || timelock::action_state(&w.env, id))
    };

    w.router().cancel_action(&w.guardian, &id);

    // Immediately after cancelling, and again at, just past, and long past the old ready time,
    // and after the grace window, the read views must all stay terminal.
    for now in [
        queued.queued_at,
        queued.eta,
        queued.eta + 1,
        queued.expires_at,
        queued.expires_at + 1,
    ] {
        w.env.ledger().set_timestamp(now);
        assert_eq!(
            w.router().try_get_queued(&id),
            Err(Ok(HyperionError::TimelockNotQueued))
        );
        assert_eq!(state(), ActionState::ResolvedOutcomeUnknown);
        assert_ne!(state(), ActionState::Ready);
        assert_eq!(
            w.router().try_execute_action(&w.admin, &id),
            Err(Ok(HyperionError::TimelockNotQueued))
        );
    }

    // The payload stays readable for audit, and nothing was applied.
    assert_eq!(w.router().get_action_payload(&id).action, action);
    assert_eq!(w.router().get_config().fee_bps, fee_before);
}
