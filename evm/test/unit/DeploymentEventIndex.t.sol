// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";

import {DeploymentEventIndex} from "../../script/DeploymentEventIndex.sol";
import {HyperionRouter} from "../../src/HyperionRouter.sol";
import {AxelarItsAdapter} from "../../src/adapters/AxelarItsAdapter.sol";
import {CctpAdapter} from "../../src/adapters/CctpAdapter.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {MockGasService} from "../mocks/MockGasService.sol";
import {MockIts} from "../mocks/MockIts.sol";
import {MockTokenMessenger} from "../mocks/MockTokenMessenger.sol";

contract DeploymentEventIndexTest is Test {
    function test_local_replay_indexes_initialization_events_by_role_and_creation_order() public {
        address admin = makeAddr("admin");
        address guardian = makeAddr("guardian");
        address treasury = makeAddr("treasury");

        MockERC20 usdc = new MockERC20("USD Coin", "USDC", 6);
        MockTokenMessenger messenger = new MockTokenMessenger();
        MockIts its = new MockIts();
        MockGasService gas = new MockGasService();
        bytes32 tokenId = keccak256("hyperion.local.usdc");
        its.setRegistered(tokenId, address(usdc));

        vm.recordLogs();

        HyperionRouter localRouter = new HyperionRouter(admin, guardian, treasury, 30, 3600, 3600);
        address provenanceStore = address(
            uint160(uint256(keccak256(abi.encodePacked(hex"d694", address(localRouter), hex"01"))))
        );
        address recoveryManager = address(
            uint160(uint256(keccak256(abi.encodePacked(hex"d694", address(localRouter), hex"02"))))
        );

        CctpAdapter cctp = new CctpAdapter(address(localRouter), address(messenger), address(usdc), admin);
        vm.startPrank(admin);
        cctp.setMessageTransmitter(address(messenger));
        cctp.setLane("stellar-testnet", 11, bytes32(uint256(1)), bytes32(uint256(2)), 7);
        vm.stopPrank();

        AxelarItsAdapter axelar =
            new AxelarItsAdapter(address(localRouter), address(its), address(gas), admin);
        vm.startPrank(admin);
        axelar.setPeer("stellar-testnet", "stellar", abi.encodePacked(bytes32(uint256(3))));
        axelar.linkToken(address(usdc), tokenId);
        vm.stopPrank();

        Vm.Log[] memory logs = vm.getRecordedLogs();

        DeploymentEventIndex.ContractRole[] memory roles = new DeploymentEventIndex.ContractRole[](5);
        roles[0] = DeploymentEventIndex.ContractRole({
            role: "router",
            account: address(localRouter),
            creationOrder: 0
        });
        roles[1] = DeploymentEventIndex.ContractRole({
            role: "provenanceStore",
            account: provenanceStore,
            creationOrder: 1
        });
        roles[2] = DeploymentEventIndex.ContractRole({
            role: "recoveryManager",
            account: recoveryManager,
            creationOrder: 2
        });
        roles[3] = DeploymentEventIndex.ContractRole({
            role: "cctpAdapter",
            account: address(cctp),
            creationOrder: 3
        });
        roles[4] = DeploymentEventIndex.ContractRole({
            role: "axelarAdapter",
            account: address(axelar),
            creationOrder: 4
        });

        DeploymentEventIndex.IndexedEvent[] memory indexedEvents =
            DeploymentEventIndex.indexInitializationEvents(logs, roles);

        // Router emits RoleGranted (admin), RoleGranted (guardian), ConfigChanged = 3 events.
        // CctpAdapter emits OwnershipTransferred, MessageTransmitterSet, LaneConfigured = 3 events.
        // AxelarItsAdapter emits OwnershipTransferred, PeerConfigured, TokenLinked = 3 events.
        assertEq(indexedEvents.length, 9);

        assertEq(indexedEvents[0].creationOrder, 0);
        assertEq(indexedEvents[0].role, "router");
        assertEq(indexedEvents[0].eventName, "RoleGranted");
        assertEq(indexedEvents[2].creationOrder, 0);
        assertEq(indexedEvents[2].eventName, "ConfigChanged");

        assertEq(indexedEvents[3].creationOrder, 3);
        assertEq(indexedEvents[3].role, "cctpAdapter");
        assertEq(indexedEvents[3].eventName, "OwnershipTransferred");
        assertEq(indexedEvents[4].eventName, "MessageTransmitterSet");
        assertEq(indexedEvents[5].eventName, "LaneConfigured");

        assertEq(indexedEvents[6].creationOrder, 4);
        assertEq(indexedEvents[6].role, "axelarAdapter");
        assertEq(indexedEvents[6].eventName, "OwnershipTransferred");
        assertEq(indexedEvents[7].eventName, "PeerConfigured");
        assertEq(indexedEvents[8].eventName, "TokenLinked");

        string memory json = DeploymentEventIndex.toJson(vm, roles, indexedEvents);
        assertEq(vm.parseJsonUint(json, ".chainId"), block.chainid);
        assertEq(vm.parseJsonString(json, ".scope"), "local-replay-audit");
        assertEq(vm.parseJsonUint(json, ".roleCount"), 5);
        assertEq(vm.parseJsonUint(json, ".eventCount"), 9);
        assertFalse(vm.keyExistsJson(json, ".status"), "index must not set deployment status");
        assertFalse(vm.keyExistsJson(json, ".deploymentStatus"), "index must not set deployment status");
    }

    function test_local_replay_index_refuses_non_local_chain() public {
        DeploymentEventIndex.ContractRole[] memory roles = new DeploymentEventIndex.ContractRole[](0);
        Vm.Log[] memory logs = new Vm.Log[](0);

        vm.chainId(1);
        vm.expectRevert("local replay only");
        DeploymentEventIndex.indexInitializationEvents(logs, roles);
    }
}
