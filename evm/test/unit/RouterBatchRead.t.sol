// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RouterBatchRead} from "../../script/RouterBatchRead.sol";
import {Destination, QuoteBlocker, RouteKind, RouteQuote} from "../../src/HyperionTypes.sol";
import {Fixture} from "../Fixture.sol";

/// @dev Minimal legacy router revision fixture supporting only feeBps and v1 quote reads.
contract LegacyRouterRevisionFixture {
    uint16 public constant LEGACY_FEE_BPS = 25;

    function feeBps() external pure returns (uint16) {
        return LEGACY_FEE_BPS;
    }

    function quote(RouteKind route, address, uint256 amount, Destination calldata, uint8)
        external
        pure
        returns (RouteQuote memory q)
    {
        q.route = route;
        q.available = false;
        q.reason = QuoteBlocker.None;
        q.grossAmount = amount;
    }
}

contract RouterBatchReadTest is Fixture {
    function test_batch_operator_reads_report_unsupported_revision_without_masking_supported_revision()
        public
    {
        LegacyRouterRevisionFixture legacy = new LegacyRouterRevisionFixture();

        address[] memory revisions = new address[](2);
        revisions[0] = address(legacy);
        revisions[1] = address(router);

        uint256 amount = 1000e6;
        RouterBatchRead.RouterBatchResult[] memory results = RouterBatchRead.readRouterBatch(
            revisions, RouteKind.Cctp, address(usdc), amount, _dest(G_ADDR), STELLAR_DECIMALS
        );

        assertEq(results.length, 2);

        // Legacy revision: feeBps supported, additive v2 quote and recovery manager unsupported.
        assertEq(results[0].router, address(legacy));
        assertEq(uint8(results[0].feeBpsStatus), uint8(RouterBatchRead.ReadStatus.Supported));
        assertEq(results[0].feeBps, legacy.LEGACY_FEE_BPS());
        assertEq(uint8(results[0].quoteV2Status), uint8(RouterBatchRead.ReadStatus.Unsupported));
        assertEq(uint8(results[0].recoveryManagerStatus), uint8(RouterBatchRead.ReadStatus.Unsupported));
        assertEq(results[0].recoveryManager, address(0));
        assertEq(RouterBatchRead.statusLabel(results[0].quoteV2Status), "unsupported");

        // Current revision: all reads succeed without being masked by the legacy failure.
        assertEq(results[1].router, address(router));
        assertEq(uint8(results[1].feeBpsStatus), uint8(RouterBatchRead.ReadStatus.Supported));
        assertEq(results[1].feeBps, FEE_BPS);
        assertEq(uint8(results[1].quoteV2Status), uint8(RouterBatchRead.ReadStatus.Supported));
        assertTrue(results[1].quoteV2.quote.available);
        assertTrue(results[1].quoteV2.breakdownKnown);
        assertEq(results[1].quoteV2.actualDebit, amount);
        assertEq(uint8(results[1].recoveryManagerStatus), uint8(RouterBatchRead.ReadStatus.Supported));
        assertEq(results[1].recoveryManager, address(recoveryManager));
        assertEq(RouterBatchRead.statusLabel(results[1].quoteV2Status), "supported");
    }

    function test_batch_operator_reads_preserve_order_when_supported_revision_is_first() public {
        LegacyRouterRevisionFixture legacy = new LegacyRouterRevisionFixture();

        address[] memory revisions = new address[](2);
        revisions[0] = address(router);
        revisions[1] = address(legacy);

        RouterBatchRead.RouterBatchResult[] memory results = RouterBatchRead.readRouterBatch(
            revisions, RouteKind.Cctp, address(usdc), 1000e6, _dest(G_ADDR), STELLAR_DECIMALS
        );

        assertEq(uint8(results[0].quoteV2Status), uint8(RouterBatchRead.ReadStatus.Supported));
        assertTrue(results[0].quoteV2.quote.available);
        assertEq(uint8(results[1].quoteV2Status), uint8(RouterBatchRead.ReadStatus.Unsupported));
        assertEq(uint8(results[1].recoveryManagerStatus), uint8(RouterBatchRead.ReadStatus.Unsupported));
    }
}
