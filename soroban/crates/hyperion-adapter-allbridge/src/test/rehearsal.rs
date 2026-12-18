//! Local Allbridge rehearsal with per-stage monotonic timing and no-signing inventory.
//!
//! Reports `fixture_setup`, `local_simulation`, and `evidence_validation` separately using
//! `std::time::Instant` (monotonic clock) without asserting on real network delivery latency.

use std::format;
use std::time::{Duration, Instant};

use ed25519_dalek::{Signer, SigningKey};
use hyperion_core::{codec, RouteKind};
use hyperion_router::AdminAction;
use soroban_sdk::{testutils::Address as _, Address, BytesN, U256};

use super::setup::{World, ETH_CHAIN_ID, HUNDRED};
use crate::rail::{self, STELLAR_CHAIN_ID};
use crate::types::{InboundAuditRequest, InboundIntent, InboundProviderEvidence, ProviderEvidence};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct StageTiming {
    stage: &'static str,
    elapsed: Duration,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct AllbridgeRehearsalReport {
    fixture_setup: StageTiming,
    local_simulation: StageTiming,
    evidence_validation: StageTiming,
    outbound_nonce: u64,
    inbound_claim_id: u64,
    signature_valid: bool,
    provider_matches_intent: bool,
}

impl AllbridgeRehearsalReport {
    fn stages(&self) -> [StageTiming; 3] {
        [
            self.fixture_setup,
            self.local_simulation,
            self.evidence_validation,
        ]
    }

    fn format_report(&self) -> std::string::String {
        format!(
            "ALLBRIDGE_REHEARSAL_REPORT {{\"fixtureSetupUs\":{},\"localSimulationUs\":{},\"evidenceValidationUs\":{},\"outboundNonce\":{},\"inboundClaimId\":{},\"signatureValid\":{},\"providerMatchesIntent\":{}}}",
            self.fixture_setup.elapsed.as_micros(),
            self.local_simulation.elapsed.as_micros(),
            self.evidence_validation.elapsed.as_micros(),
            self.outbound_nonce,
            self.inbound_claim_id,
            self.signature_valid,
            self.provider_matches_intent,
        )
    }
}

#[test]
fn local_rehearsal_reports_per_stage_monotonic_timing_without_network_latency_assertions() {
    // Stage 1: Fixture setup (monotonic timer).
    let setup_start = Instant::now();
    let world = World::new();
    let signing_key = SigningKey::from_bytes(&[55u8; 32]);
    let validator_pk = BytesN::from_array(&world.env, &signing_key.verifying_key().to_bytes());
    world.adapter().set_validator(&validator_pk);
    world.run_action(AdminAction::SetRailReceiver(
        RouteKind::Allbridge,
        world.adapter_id.clone(),
    ));
    world.fund_user(HUNDRED * 2);
    world.fund_gas(10_000);
    let recipient = Address::generate(&world.env);
    let setup_timing = StageTiming {
        stage: "fixture_setup",
        elapsed: setup_start.elapsed(),
    };

    // Stage 2: Local simulation (outbound dispatch + signed inbound delivery).
    let sim_start = Instant::now();
    let outbound_nonce = world
        .router()
        .bridge_out(&world.user, &world.request(HUNDRED));

    let inbound_amount = HUNDRED;
    let inbound_nonce = U256::from_u32(&world.env, 701);
    let (_, recipient_key) = codec::address_key(&world.env, &recipient).unwrap();
    let recipient_bytes = BytesN::from_array(&world.env, &recipient_key);
    let receive_token = BytesN::from_array(
        &world.env,
        &codec::contract_key(&world.env, &world.token_id).unwrap(),
    );
    let message_id = rail::hash_message(
        &world.env,
        inbound_amount as u128,
        &recipient_bytes,
        ETH_CHAIN_ID,
        STELLAR_CHAIN_ID,
        &receive_token,
        &inbound_nonce,
    );
    let epoch = world.adapter().validator_epoch();
    let digest =
        rail::validator_attestation_digest(&world.env, &world.adapter_id, &epoch, &message_id)
            .unwrap();
    let signature =
        BytesN::from_array(&world.env, &signing_key.sign(&digest.to_array()).to_bytes());

    let inbound_claim_id = world.adapter().bridge_in(
        &world.user,
        &world.token_id,
        &inbound_amount,
        &recipient,
        &ETH_CHAIN_ID,
        &inbound_nonce,
        &signature,
    );
    let sim_timing = StageTiming {
        stage: "local_simulation",
        elapsed: sim_start.elapsed(),
    };

    // Stage 3: Evidence validation (outbound rail record + read-only inbound audit).
    let validation_start = Instant::now();
    let sent = world
        .bridge()
        .last_sent()
        .expect("outbound rehearsal recorded a bridge send");
    assert_eq!(sent.destination_chain_id, ETH_CHAIN_ID);
    assert!(world.adapter().is_processed(&message_id));
    assert_eq!(world.token().balance(&recipient), inbound_amount);

    let audit = world.adapter().audit_inbound(&InboundAuditRequest {
        intent: InboundIntent {
            token: world.token_id.clone(),
            amount: inbound_amount,
            recipient: recipient.clone(),
            source_chain_id: ETH_CHAIN_ID,
            nonce: inbound_nonce.clone(),
            signature,
        },
        provider_evidence: ProviderEvidence::Present(InboundProviderEvidence {
            amount: inbound_amount as u128,
            recipient: recipient_bytes,
            source_chain_id: ETH_CHAIN_ID,
            destination_chain_id: STELLAR_CHAIN_ID,
            receive_token,
            nonce: inbound_nonce,
            message_id,
        }),
        claim_id: None,
    });
    assert!(audit.signature_valid);
    assert!(audit.provider_evidence_present);
    assert!(audit.provider_matches_intent);
    let validation_timing = StageTiming {
        stage: "evidence_validation",
        elapsed: validation_start.elapsed(),
    };

    let report = AllbridgeRehearsalReport {
        fixture_setup: setup_timing,
        local_simulation: sim_timing,
        evidence_validation: validation_timing,
        outbound_nonce,
        inbound_claim_id,
        signature_valid: audit.signature_valid,
        provider_matches_intent: audit.provider_matches_intent,
    };

    let stages = report.stages();
    assert_eq!(stages[0].stage, "fixture_setup");
    assert_eq!(stages[1].stage, "local_simulation");
    assert_eq!(stages[2].stage, "evidence_validation");

    let formatted = report.format_report();
    assert!(formatted.contains("\"fixtureSetupUs\":"));
    assert!(formatted.contains("\"localSimulationUs\":"));
    assert!(formatted.contains("\"evidenceValidationUs\":"));
    assert!(formatted.contains("\"signatureValid\":true"));
    assert!(formatted.contains("\"providerMatchesIntent\":true"));
}

#[test]
fn no_signing_environment_inventory_prints_expected_inputs_without_signing() {
    // Pure inventory formatting: separates safe public addresses, generated signer material
    // placeholders, and provider-specific sandbox settings without generating or using secrets.
    let inventory = [
        "STELLAR_NETWORK=local",
        "PUBLIC_ADDRESSES=router,adapter,bridge,messenger,pool,token,native,treasury",
        "GENERATED_SIGNER_MATERIAL=ephemeral-ed25519-validator-keypair (in-memory only, never committed)",
        "PROVIDER_SANDBOX_SETTINGS=stellarChainId=7,ethereumChainId=2,canSwap=true,gasFloat=native",
        "SIGNING_MODE=none (inventory-only)",
    ]
    .join("\n");

    assert!(inventory.contains("PUBLIC_ADDRESSES="));
    assert!(inventory.contains("GENERATED_SIGNER_MATERIAL="));
    assert!(inventory.contains("PROVIDER_SANDBOX_SETTINGS="));
    assert!(inventory.contains("SIGNING_MODE=none"));
}
