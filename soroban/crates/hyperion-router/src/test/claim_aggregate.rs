//! Exact liabilities across several parked claims for one token.
use super::{
    doubles::Delivery,
    setup::{World, HUNDRED},
};
use hyperion_core::{AddressKind, RouteKind};
use soroban_sdk::Address;

fn park(w: &World, token: &Address, amount: i128, nonce: u64) -> u64 {
    w.rail().deliver(&Delivery {
        route: RouteKind::Cctp,
        token: token.clone(),
        amount,
        recipient: w.recipient.clone(),
        recipient_kind: AddressKind::Account,
        source_chain: w.ethereum(),
        source_nonce: nonce,
    })
}

#[test]
fn settling_the_middle_claim_leaves_the_exact_remaining_aggregate() {
    let w = World::new();
    let token = w.with_failable_token();
    // A blocked recipient forces every delivery to park as an independent claim.
    w.failable(&token).set_blocked(&w.recipient, &true);
    w.failable(&token).mint(&w.rail_id, &(HUNDRED * 6));

    // Distinct amounts, so a wrong record cannot hide behind an equal one.
    let first = park(&w, &token, HUNDRED, 951);
    let middle = park(&w, &token, HUNDRED * 2, 952);
    let last = park(&w, &token, HUNDRED * 3, 953);
    assert_eq!(w.router().claim_liability(&token).outstanding, HUNDRED * 6);

    w.failable(&token).set_blocked(&w.recipient, &false);
    w.router().settle_claim(&w.user, &middle);

    // Remaining aggregate is exactly first + last, whatever order claims settled in.
    assert_eq!(
        w.router().claim_liability(&token).outstanding,
        HUNDRED + HUNDRED * 3
    );
    // Record identities: the middle claim is settled; the others are untouched.
    assert!(w.router().get_claim(&middle).settled);
    let a = w.router().get_claim(&first);
    let c = w.router().get_claim(&last);
    assert!(!a.settled && !c.settled);
    assert_eq!((a.id, a.amount, a.source_nonce), (first, HUNDRED, 951));
    assert_eq!((c.id, c.amount, c.source_nonce), (last, HUNDRED * 3, 953));
}
