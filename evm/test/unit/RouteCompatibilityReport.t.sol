// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";

import {RouteCompatibilityReport} from "../../script/RouteCompatibilityReport.s.sol";
import {HyperionRouter} from "../../src/HyperionRouter.sol";
import {RouteKind} from "../../src/HyperionTypes.sol";
import {Fixture} from "../Fixture.sol";

contract RouteCompatibilityReportTest is Fixture {
    RouteCompatibilityReport private reporter;

    function setUp() public override {
        super.setUp();
        reporter = new RouteCompatibilityReport();
    }

    function test_local_anvil_compatibility_report_distinguishes_dev_readiness_from_app_activation()
        public
    {
        vm.chainId(31_337);
        vm.record();
        vm.recordLogs();

        RouteCompatibilityReport.Report memory report =
            reporter.inspectRouter(router, STELLAR, "0.8.28+commit.7893614a", "cancun");

        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 0, "compatibility report must emit no logs");
        (, bytes32[] memory routerWrites) = vm.accesses(address(router));
        assertEq(routerWrites.length, 0, "compatibility report must not write router state");

        assertEq(report.chainId, 31_337);
        assertEq(report.router, address(router));
        assertEq(report.observedSolcVersion, "0.8.28+commit.7893614a");
        assertEq(report.observedEvmVersion, "cancun");
        assertFalse(report.routerPaused);
        assertTrue(report.evmDevelopmentReady);
        assertFalse(report.appActivated, "local EVM readiness must never imply app activation");

        assertEq(report.supportedSelectors[0], HyperionRouter.quote.selector);
        assertEq(report.supportedSelectors[1], HyperionRouter.quoteV2.selector);
        assertEq(report.supportedSelectors[2], HyperionRouter.quoteAll.selector);
        assertEq(report.supportedSelectors[5], HyperionRouter.bridgeOut.selector);

        assertTrue(report.routes[uint8(RouteKind.Cctp)].enabled);
        assertFalse(report.routes[uint8(RouteKind.Cctp)].paused);
        assertEq(report.routes[uint8(RouteKind.Cctp)].adapter, address(cctpRail));
        assertTrue(report.routes[uint8(RouteKind.Cctp)].adapterSupportsChain);
    }

    function test_paused_router_is_not_development_ready() public {
        vm.prank(guardian);
        router.pause();

        RouteCompatibilityReport.Report memory report =
            reporter.inspectRouter(router, STELLAR, "0.8.28+commit.7893614a", "cancun");

        assertTrue(report.routerPaused);
        assertFalse(report.evmDevelopmentReady);
        assertFalse(report.appActivated);
    }
}
