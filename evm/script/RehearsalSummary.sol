// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";
import {console} from "forge-std/console.sol";

/// @title Operator rehearsal summary formatter for local signed-transfer examples
/// @notice Prints independent types and raw units for native gas budgets (wei) and token fees
/// (raw token units) so operators never conflate native currency with bridged or relayer tokens.
library RehearsalSummary {
    struct SignedTransferExample {
        string label;
        uint256 nativeGasBudgetWei;
        uint256 tokenFeeRawUnits;
        address feeToken;
        uint256 transferAmountRawUnits;
        address transferToken;
    }

    function formatNativeGasBudget(Vm vm, uint256 nativeGasBudgetWei)
        internal
        pure
        returns (string memory)
    {
        return string.concat(
            "native gas budget [type: native uint256, unit: wei] = ", vm.toString(nativeGasBudgetWei)
        );
    }

    function formatTokenFee(Vm vm, uint256 tokenFeeRawUnits) internal pure returns (string memory) {
        return string.concat(
            "token fee [type: token uint256, unit: raw-token-units] = ", vm.toString(tokenFeeRawUnits)
        );
    }

    function formatTransferAmount(Vm vm, uint256 transferAmountRawUnits)
        internal
        pure
        returns (string memory)
    {
        return string.concat(
            "transfer amount [type: token uint256, unit: raw-token-units] = ",
            vm.toString(transferAmountRawUnits)
        );
    }

    function printSignedTransferSummary(Vm vm, SignedTransferExample memory example) internal pure {
        console.log("");
        console.log("signed-transfer example ", example.label);
        console.log("  transfer token      ", example.transferToken);
        console.log("  fee token           ", example.feeToken);
        console.log(" ", formatTransferAmount(vm, example.transferAmountRawUnits));
        console.log(" ", formatNativeGasBudget(vm, example.nativeGasBudgetWei));
        console.log(" ", formatTokenFee(vm, example.tokenFeeRawUnits));
    }
}
