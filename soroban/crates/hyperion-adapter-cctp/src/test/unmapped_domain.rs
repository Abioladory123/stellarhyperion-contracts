//! Read-only quote diagnostics for an app network that has no configured Circle domain.

use hyperion_core::HyperionError;
use soroban_sdk::String;

use super::setup::World;

#[test]
fn quoting_an_unmapped_network_names_the_missing_domain() {
    // Ethereum is linked in the fixture; Base is a known app network with no Circle domain.
    let w = World::new();
    let base = String::from_str(&w.env, "base");

    // The refusal is `UnknownChain`, i.e. "no Circle domain configured", not an amount or fee error.
    assert_eq!(
        w.adapter().try_quote_dispatch(&base, &100_000),
        Err(Ok(HyperionError::UnknownChain))
    );
    assert_eq!(
        w.adapter().try_domain_for(&base),
        Err(Ok(HyperionError::UnknownChain))
    );
}

#[test]
fn an_unmapped_quote_is_read_only_and_leaves_the_linked_lane_alone() {
    let w = World::new();
    let base = String::from_str(&w.env, "base");
    let before = w.adapter().quote_dispatch(&w.ethereum(), &100_000);

    let _ = w.adapter().try_quote_dispatch(&base, &100_000);

    // Only local fixture state is read: the linked lane quotes exactly as before and the
    // unmapped network is still unmapped.
    assert_eq!(w.adapter().quote_dispatch(&w.ethereum(), &100_000), before);
    assert_eq!(
        w.adapter().try_domain_for(&base),
        Err(Ok(HyperionError::UnknownChain))
    );
}
