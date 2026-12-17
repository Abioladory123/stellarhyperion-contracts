// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RehearsalSummary} from "../../script/RehearsalSummary.sol";
import {
    OutboundRecord,
    RouteKind,
    RouteQuote,
    TransferIntent
} from "../../src/HyperionTypes.sol";
import {Fixture} from "../Fixture.sol";

contract RehearsalSummaryTest is Fixture {
    uint256 private ownerKey;

    function setUp() public override {
        (alice, ownerKey) = makeAddrAndKey("rehearsal-intent-owner");
        super.setUp();
        vm.deal(stranger, 10 ether);
    }

    function test_signed_transfer_rehearsal_summary_prints_distinct_units_for_nonzero_quantities() public {
        uint256 transferAmount = 1_000e6;
        uint256 nativeGasBudget = 0.05 ether;
        uint256 relayerFee = 3e6;

        RouteQuote memory quote = router.quote(
            RouteKind.Cctp, address(usdc), transferAmount, _dest(G_ADDR), STELLAR_DECIMALS
        );
        assertTrue(quote.available);
        assertGt(quote.fee, 0, "protocol token fee must be nonzero");

        TransferIntent memory intent = TransferIntent({
            sender: alice,
            token: address(usdc),
            amount: transferAmount,
            route: RouteKind.Cctp,
            destination: _dest(G_ADDR),
            destinationDecimals: STELLAR_DECIMALS,
            minDestinationAmount: quote.destinationAmount,
            maxProviderBudget: nativeGasBudget,
            nonce: router.intentNonce(alice),
            deadline: block.timestamp + 1 hours,
            chainId: block.chainid,
            router: address(router)
        });

        bytes32 digest = router.hashTransferIntentWithRelayerFee(intent, address(usdc), relayerFee);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey, digest);
        bytes memory signature = abi.encodePacked(r, s, v);

        vm.prank(stranger);
        uint64 nonce = router.bridgeOutWithRelayerFee{value: nativeGasBudget}(
            intent, signature, address(usdc), relayerFee
        );

        OutboundRecord memory record = router.outboundRecord(nonce);
        uint256 totalTokenFee = record.fee + relayerFee;
        assertGt(nativeGasBudget, 0, "native gas budget must be nonzero");
        assertGt(totalTokenFee, 0, "token fee must be nonzero");
        assertNotEq(nativeGasBudget, totalTokenFee, "native wei and token raw units differ");

        RehearsalSummary.SignedTransferExample memory example = RehearsalSummary.SignedTransferExample({
            label: "local-signed-relayer-fee-transfer",
            nativeGasBudgetWei: nativeGasBudget,
            tokenFeeRawUnits: totalTokenFee,
            feeToken: address(usdc),
            transferAmountRawUnits: transferAmount,
            transferToken: address(usdc)
        });

        RehearsalSummary.printSignedTransferSummary(vm, example);

        string memory gasLine = RehearsalSummary.formatNativeGasBudget(vm, example.nativeGasBudgetWei);
        string memory feeLine = RehearsalSummary.formatTokenFee(vm, example.tokenFeeRawUnits);
        string memory amountLine =
            RehearsalSummary.formatTransferAmount(vm, example.transferAmountRawUnits);

        assertEq(
            gasLine,
            string.concat(
                "native gas budget [type: native uint256, unit: wei] = ", vm.toString(nativeGasBudget)
            )
        );
        assertEq(
            feeLine,
            string.concat(
                "token fee [type: token uint256, unit: raw-token-units] = ", vm.toString(totalTokenFee)
            )
        );
        assertEq(
            amountLine,
            string.concat(
                "transfer amount [type: token uint256, unit: raw-token-units] = ",
                vm.toString(transferAmount)
            )
        );
    }
}
