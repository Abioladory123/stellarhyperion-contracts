// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Destination, RouteKind, RouteQuoteV2} from "../src/HyperionTypes.sol";
import {IHyperionRouter} from "../src/interfaces/IHyperionRouter.sol";

/// @title Batch operator read helper across heterogeneous router revisions
/// @notice Queries multiple router revisions without letting an unsupported selector on one
/// revision revert or mask the successful read from another.
library RouterBatchRead {
    enum ReadStatus {
        Supported,
        Unsupported
    }

    struct RouterBatchResult {
        address router;
        ReadStatus feeBpsStatus;
        uint16 feeBps;
        ReadStatus quoteV2Status;
        RouteQuoteV2 quoteV2;
        ReadStatus recoveryManagerStatus;
        address recoveryManager;
    }

    function readRouterBatch(
        address[] memory routers,
        RouteKind route,
        address token,
        uint256 amount,
        Destination memory destination,
        uint8 destinationDecimals
    ) internal view returns (RouterBatchResult[] memory results) {
        results = new RouterBatchResult[](routers.length);
        for (uint256 i = 0; i < routers.length; ++i) {
            results[i] = _readSingle(routers[i], route, token, amount, destination, destinationDecimals);
        }
    }

    function statusLabel(ReadStatus status) internal pure returns (string memory) {
        return status == ReadStatus.Supported ? "supported" : "unsupported";
    }

    function _readSingle(
        address target,
        RouteKind route,
        address token,
        uint256 amount,
        Destination memory destination,
        uint8 destinationDecimals
    ) private view returns (RouterBatchResult memory result) {
        result.router = target;
        if (target.code.length == 0) {
            result.feeBpsStatus = ReadStatus.Unsupported;
            result.quoteV2Status = ReadStatus.Unsupported;
            result.recoveryManagerStatus = ReadStatus.Unsupported;
            return result;
        }

        (bool feeOk, bytes memory feeData) = target.staticcall(abi.encodeWithSignature("feeBps()"));
        if (feeOk && feeData.length == 32) {
            result.feeBpsStatus = ReadStatus.Supported;
            result.feeBps = abi.decode(feeData, (uint16));
        } else {
            result.feeBpsStatus = ReadStatus.Unsupported;
        }

        (bool quoteOk, bytes memory quoteData) = target.staticcall(
            abi.encodeCall(IHyperionRouter.quoteV2, (route, token, amount, destination, destinationDecimals))
        );
        if (quoteOk && quoteData.length >= 32) {
            result.quoteV2Status = ReadStatus.Supported;
            result.quoteV2 = abi.decode(quoteData, (RouteQuoteV2));
        } else {
            result.quoteV2Status = ReadStatus.Unsupported;
        }

        (bool recoveryOk, bytes memory recoveryData) =
            target.staticcall(abi.encodeWithSignature("TOKEN_RECOVERY_MANAGER()"));
        if (recoveryOk && recoveryData.length == 32) {
            result.recoveryManagerStatus = ReadStatus.Supported;
            result.recoveryManager = abi.decode(recoveryData, (address));
        } else {
            result.recoveryManagerStatus = ReadStatus.Unsupported;
        }
    }
}
