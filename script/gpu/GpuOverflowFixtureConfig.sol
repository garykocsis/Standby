// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/*//////////////////////////////////////////////////////////////
                             LIBRARIES
//////////////////////////////////////////////////////////////*/

/// @title GpuOverflowFixtureConfig
/// @notice The numerical values of the GPU Overflow demonstration fixture, in raw six-decimal units.
/// @dev Fixture / demo constants only, separate from `StandbyFixtureConfig` so the canonical A1–A4 fixture is
///      untouched. The pool topology, fee, tick spacing, quality boundary and LP range are the canonical
///      values and are deliberately not restated here; only the quantities that differ are.
///
///      `EXPECTED_INITIAL_S` is an expected verification value for the fixture's authoritative derivation. It
///      must never become production economic state or an input to one. No production contract may read this
///      library.
library GpuOverflowFixtureConfig {
    /// @dev Active liquidity of the single LP position. One fifth of the canonical liquidity, which scales the
    ///      initial Supporting Capacity from 80,000 MockUSDC to approximately 16,000 MockUSDC.
    uint128 internal constant LIQUIDITY = 1_341_415_998_051;

    /// @dev The expected initial Supporting Capacity, in raw MockUSDC units. Calibrated by running the
    ///      bootstrap and reading the Hook's authoritative derivation.
    uint256 internal constant EXPECTED_INITIAL_S = 16_000_000_000;

    /// @dev The MockUSTB each of the market trader and the treasury is funded with. Round over-provision, so
    ///      neither route's outcome can turn on input balance.
    uint256 internal constant INPUT_FUNDING = 100_000_000_000;
}
