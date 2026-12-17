// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";

import {AxelarItsAdapter} from "../src/adapters/AxelarItsAdapter.sol";
import {CctpAdapter} from "../src/adapters/CctpAdapter.sol";
import {IHyperionRouter} from "../src/interfaces/IHyperionRouter.sol";

/// @title Local replay deployment event indexer for audit and documentation
/// @notice Indexes public fixture initialization events by contract role and creation order.
/// Never sets deployment status and never contacts production endpoints.
library DeploymentEventIndex {
    bytes32 private constant ROLE_GRANTED_TOPIC = keccak256("RoleGranted(bytes32,address,address)");
    bytes32 private constant OWNERSHIP_TRANSFERRED_TOPIC =
        keccak256("OwnershipTransferred(address,address)");

    struct ContractRole {
        string role;
        address account;
        uint256 creationOrder;
    }

    struct IndexedEvent {
        uint256 creationOrder;
        string role;
        address emitter;
        bytes32 topic0;
        string eventName;
        uint256 globalLogIndex;
    }

    function requireLocalReplayChain() internal view {
        require(block.chainid == 31_337 || block.chainid == 1337, "local replay only");
    }

    function indexInitializationEvents(Vm.Log[] memory logs, ContractRole[] memory roles)
        internal
        view
        returns (IndexedEvent[] memory indexedEvents)
    {
        requireLocalReplayChain();

        uint256 total;
        for (uint256 r = 0; r < roles.length; ++r) {
            for (uint256 i = 0; i < logs.length; ++i) {
                if (logs[i].emitter == roles[r].account) {
                    ++total;
                }
            }
        }

        indexedEvents = new IndexedEvent[](total);
        uint256 cursor;
        for (uint256 r = 0; r < roles.length; ++r) {
            ContractRole memory entry = roles[r];
            for (uint256 i = 0; i < logs.length; ++i) {
                if (logs[i].emitter != entry.account) continue;
                bytes32 topic0 = logs[i].topics.length > 0 ? logs[i].topics[0] : bytes32(0);
                indexedEvents[cursor++] = IndexedEvent({
                    creationOrder: entry.creationOrder,
                    role: entry.role,
                    emitter: entry.account,
                    topic0: topic0,
                    eventName: classifyEvent(topic0),
                    globalLogIndex: i
                });
            }
        }
    }

    function classifyEvent(bytes32 topic0) internal pure returns (string memory) {
        if (topic0 == ROLE_GRANTED_TOPIC) return "RoleGranted";
        if (topic0 == OWNERSHIP_TRANSFERRED_TOPIC) return "OwnershipTransferred";
        if (topic0 == IHyperionRouter.ConfigChanged.selector) return "ConfigChanged";
        if (topic0 == IHyperionRouter.ActionQueued.selector) return "ActionQueued";
        if (topic0 == CctpAdapter.MessageTransmitterSet.selector) return "MessageTransmitterSet";
        if (topic0 == CctpAdapter.LaneConfigured.selector) return "LaneConfigured";
        if (topic0 == AxelarItsAdapter.PeerConfigured.selector) return "PeerConfigured";
        if (topic0 == AxelarItsAdapter.TokenLinked.selector) return "TokenLinked";
        return "Unknown";
    }

    function toJson(Vm vm, ContractRole[] memory roles, IndexedEvent[] memory indexedEvents)
        internal
        view
        returns (string memory)
    {
        requireLocalReplayChain();

        string memory rolesJson = _serializeRoles(vm, roles, indexedEvents);
        string memory eventsJson = _serializeEvents(vm, indexedEvents);

        return string.concat(
            "{\"chainId\":",
            vm.toString(block.chainid),
            ",\"scope\":\"local-replay-audit\",\"roleCount\":",
            vm.toString(roles.length),
            ",\"eventCount\":",
            vm.toString(indexedEvents.length),
            ",\"roles\":",
            rolesJson,
            ",\"events\":",
            eventsJson,
            "}"
        );
    }

    function _serializeRoles(Vm vm, ContractRole[] memory roles, IndexedEvent[] memory indexedEvents)
        private
        pure
        returns (string memory out)
    {
        out = "[";
        for (uint256 r = 0; r < roles.length; ++r) {
            uint256 count;
            for (uint256 i = 0; i < indexedEvents.length; ++i) {
                if (indexedEvents[i].creationOrder == roles[r].creationOrder) {
                    ++count;
                }
            }
            if (r > 0) out = string.concat(out, ",");
            out = string.concat(
                out,
                "{\"creationOrder\":",
                vm.toString(roles[r].creationOrder),
                ",\"role\":\"",
                roles[r].role,
                "\",\"address\":\"",
                vm.toString(roles[r].account),
                "\",\"eventCount\":",
                vm.toString(count),
                "}"
            );
        }
        out = string.concat(out, "]");
    }

    function _serializeEvents(Vm vm, IndexedEvent[] memory indexedEvents)
        private
        pure
        returns (string memory out)
    {
        out = "[";
        for (uint256 i = 0; i < indexedEvents.length; ++i) {
            IndexedEvent memory item = indexedEvents[i];
            if (i > 0) out = string.concat(out, ",");
            out = string.concat(
                out,
                "{\"creationOrder\":",
                vm.toString(item.creationOrder),
                ",\"role\":\"",
                item.role,
                "\",\"emitter\":\"",
                vm.toString(item.emitter),
                "\",\"eventName\":\"",
                item.eventName,
                "\",\"topic0\":\"",
                vm.toString(item.topic0),
                "\",\"globalLogIndex\":",
                vm.toString(item.globalLogIndex),
                "}"
            );
        }
        out = string.concat(out, "]");
    }
}
