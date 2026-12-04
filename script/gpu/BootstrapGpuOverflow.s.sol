// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/*//////////////////////////////////////////////////////////////
                              IMPORTS
//////////////////////////////////////////////////////////////*/

import {console2} from "forge-std/console2.sol";

import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";

import {BootstrapStandby} from "../BootstrapStandby.s.sol";
import {StandbyEnvironment, StandbyActors} from "../helpers/StandbyEnvironment.sol";
import {StandbyFixtureConfig} from "../helpers/StandbyFixtureConfig.sol";
import {GpuOverflowFixtureConfig} from "./GpuOverflowFixtureConfig.sol";

/*//////////////////////////////////////////////////////////////
                             CONTRACTS
//////////////////////////////////////////////////////////////*/

/// @title BootstrapGpuOverflow
/// @notice Brings an already-deployed Standby environment to the GPU Overflow pre-admission state.
/// @dev Follows the `BootstrapStandby` pattern and reuses its pool initialization and service activation
///      unchanged by inheriting them. What differs is the fixture: one fifth of the canonical liquidity, and
///      the treasury as both Beneficiary and exerciser, funded and approved for both funding routes.
///
///      Like its parent, it is not privileged. Every step is an ordinary external call from the account that
///      is authorized to make it, so no Supporting Capacity, obligation, commitment or pool value is written
///      directly. It admits no commitment: the protected run admits one afterwards through the production O1
///      transition, and the spot run never does. Both runs therefore share this exact bootstrap.
///
///      The parent's `run()` and `bootstrapStandby()` are inherited and would bootstrap the canonical
///      fixture. This contract is driven through `bootstrapGpuOverflow()`.
contract BootstrapGpuOverflow is BootstrapStandby {
    using StateLibrary for IPoolManager;

    /*//////////////////////////////////////////////////////////////
                                ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @notice Thrown when the Beneficiary and the exerciser are not the single treasury account.
    /// @param beneficiary The configured Beneficiary.
    /// @param exerciseAuthority The configured exercise authority.
    error BootstrapGpuOverflow__TreasuryRolesDiffer(address beneficiary, address exerciseAuthority);

    /// @notice Thrown when the bootstrapped pool is not at the canonical initial tick.
    /// @param expected The canonical initial tick.
    /// @param actual The tick the PoolManager reports.
    error BootstrapGpuOverflow__InitialTickMismatch(int24 expected, int24 actual);

    /// @notice Thrown when the bootstrapped pool does not hold exactly the GPU fixture liquidity.
    /// @param expected The fixture liquidity.
    /// @param actual The active liquidity the PoolManager reports.
    error BootstrapGpuOverflow__ActiveLiquidityMismatch(uint128 expected, uint128 actual);

    /// @notice Thrown when the Hook does not derive the expected initial Supporting Capacity.
    /// @param expected The expected initial Supporting Capacity.
    /// @param actual The Supporting Capacity the Hook derives.
    error BootstrapGpuOverflow__SupportingCapacityMismatch(uint256 expected, uint256 actual);

    /// @notice Thrown when the service does not begin free of Capacity Obligation or commitments.
    /// @param obligation The Aggregate Capacity Obligation the Hook derives.
    /// @param nextCommitmentId The identity the next admission would receive.
    error BootstrapGpuOverflow__NotCommitmentFree(uint256 obligation, uint256 nextCommitmentId);

    /*//////////////////////////////////////////////////////////////
                         EXTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice Script entrypoint: bootstraps the environment named by the local environment.
    /// @dev Reads the same `STANDBY_*` variables as `BootstrapStandby`. `STANDBY_TRADER` is the market
    ///      trader, and `STANDBY_BENEFICIARY` and `STANDBY_EXERCISE_AUTHORITY` are both the treasury.
    /// @return poolKey The Hook-bound PoolKey the service was activated over.
    /// @return serviceId The identity of the activated Protected Execution Service.
    function bootstrapGpuOverflow() external returns (PoolKey memory poolKey, PoolId serviceId) {
        StandbyEnvironment memory environment = _environmentFromEnv();
        StandbyActors memory actors = _actorsFromEnv();

        if (actors.beneficiary != actors.exerciseAuthority) {
            revert BootstrapGpuOverflow__TreasuryRolesDiffer(actors.beneficiary, actors.exerciseAuthority);
        }

        poolKey = canonicalPoolKey(environment);

        _initializeCanonicalPool(environment, poolKey);
        serviceId = _activateCanonicalService(environment, actors, poolKey);

        _seedGpuEligibility(environment, actors);
        _fundAndApproveGpuActors(environment, actors);
        _addGpuLiquidity(environment, actors, poolKey);

        _requireGpuBootstrapState(environment, serviceId);

        console2.log("GPU Overflow Supporting Capacity:", environment.hook.supportingCapacity());
        console2.log("GPU Overflow Capacity Obligation:", environment.hook.aggregateObligation());
        console2.logBytes32(PoolId.unwrap(serviceId));
    }

    /*//////////////////////////////////////////////////////////////
                         INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Grants the eligibility the two funding routes need, identically in both runs.
    ///
    ///      The treasury is eligible as a Beneficiary (protected route) and as a trader (spot route). The
    ///      market trader is eligible as a trader only, and the provider as a liquidity provider only.
    function _seedGpuEligibility(StandbyEnvironment memory _environment, StandbyActors memory _actors) internal {
        vm.startBroadcast(_actors.registryAdmin);

        _environment.registry.setBeneficiaryEligibility(_actors.beneficiary, true);
        _environment.registry.setTraderEligibility(_actors.beneficiary, true);
        _environment.registry.setTraderEligibility(_actors.trader, true);
        _environment.registry.setLiquidityEligibility(_actors.liquidityProvider, true);

        vm.stopBroadcast();
    }

    /// @dev Funds and approves the actors with the input currency each route needs.
    ///
    ///      The protected direction spends MockUSTB, so that is the only input currency funded. The treasury
    ///      holds no MockUSDC, so every unit it ends with came from its funding route. It approves both the
    ///      ordinary swap perimeter (spot route) and the ExerciseRouter (protected route) for the same
    ///      amount of MockUSTB in both runs, so the two runs start with identical balances and allowances.
    function _fundAndApproveGpuActors(StandbyEnvironment memory _environment, StandbyActors memory _actors) internal {
        vm.startBroadcast();

        _environment.ustb.mint(_actors.liquidityProvider, CANONICAL_ACTOR_FUNDING);
        _environment.usdc.mint(_actors.liquidityProvider, CANONICAL_ACTOR_FUNDING);

        _environment.ustb.mint(_actors.trader, GpuOverflowFixtureConfig.INPUT_FUNDING);
        _environment.ustb.mint(_actors.beneficiary, GpuOverflowFixtureConfig.INPUT_FUNDING);

        vm.stopBroadcast();

        vm.startBroadcast(_actors.liquidityProvider);
        _environment.ustb.approve(address(_environment.liquidityPerimeter), type(uint256).max);
        _environment.usdc.approve(address(_environment.liquidityPerimeter), type(uint256).max);
        vm.stopBroadcast();

        vm.startBroadcast(_actors.trader);
        _environment.ustb.approve(address(_environment.swapPerimeter), type(uint256).max);
        vm.stopBroadcast();

        vm.startBroadcast(_actors.beneficiary);
        _environment.ustb.approve(address(_environment.swapPerimeter), type(uint256).max);
        _environment.ustb.approve(address(_environment.exerciseRouter), type(uint256).max);
        vm.stopBroadcast();
    }

    /// @dev Adds the GPU fixture position through the trusted liquidity perimeter, spanning the whole
    ///      service domain exactly as the canonical position does, at one fifth of its liquidity.
    function _addGpuLiquidity(
        StandbyEnvironment memory _environment,
        StandbyActors memory _actors,
        PoolKey memory _poolKey
    ) internal {
        ModifyLiquidityParams memory params = ModifyLiquidityParams({
            tickLower: StandbyFixtureConfig.LP_TICK_LOWER,
            tickUpper: StandbyFixtureConfig.LP_TICK_UPPER,
            liquidityDelta: int256(uint256(GpuOverflowFixtureConfig.LIQUIDITY)),
            salt: bytes32(0)
        });

        vm.startBroadcast(_actors.liquidityProvider);

        _environment.liquidityPerimeter.modifyLiquidity(_poolKey, params, bytes(""));

        vm.stopBroadcast();
    }

    /// @dev Requires the bootstrapped system to stand at the GPU pre-admission state: the canonical initial
    ///      tick, exactly the fixture liquidity, the expected Supporting Capacity, and no obligation or
    ///      commitment. Fixture-fidelity checks, not protocol rules.
    function _requireGpuBootstrapState(StandbyEnvironment memory _environment, PoolId _serviceId) internal view {
        (, int24 tick,,) = _environment.poolManager.getSlot0(_serviceId);

        if (tick != StandbyFixtureConfig.INITIAL_TICK) {
            revert BootstrapGpuOverflow__InitialTickMismatch(StandbyFixtureConfig.INITIAL_TICK, tick);
        }

        uint128 liquidity = _environment.poolManager.getLiquidity(_serviceId);

        if (liquidity != GpuOverflowFixtureConfig.LIQUIDITY) {
            revert BootstrapGpuOverflow__ActiveLiquidityMismatch(GpuOverflowFixtureConfig.LIQUIDITY, liquidity);
        }

        uint256 capacity = _environment.hook.supportingCapacity();

        if (capacity != GpuOverflowFixtureConfig.EXPECTED_INITIAL_S) {
            revert BootstrapGpuOverflow__SupportingCapacityMismatch(
                GpuOverflowFixtureConfig.EXPECTED_INITIAL_S, capacity
            );
        }

        uint256 obligation = _environment.hook.aggregateObligation();
        uint256 nextCommitmentId = _environment.hook.nextCommitmentId();

        if (obligation != 0 || nextCommitmentId != 1) {
            revert BootstrapGpuOverflow__NotCommitmentFree(obligation, nextCommitmentId);
        }
    }
}
