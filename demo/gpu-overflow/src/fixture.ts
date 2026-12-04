// GPU Overflow fixture values. Integer raw base units (six decimals) and UTC seconds throughout.
//
// These are demo constants, never protocol truth. The chain is the authority: the CLI reads every outcome from
// the hook, the PoolManager and the tokens, and uses these values only to propose transactions and to assert
// that the observed results still match what was calibrated and frozen.

export const DECIMALS = 6;
export const UNIT = 10n ** BigInt(DECIMALS);

const utc = (iso: string): bigint => BigInt(Date.parse(iso) / 1000);

/** Fixture clock. Anvil is started before the first event so the fixture replays on any later day. */
export const CLOCK = {
  genesis: utc("2026-12-03T19:00:00Z"),
  preAdmission: utc("2026-12-03T20:00:00Z"),
  admit: utc("2026-12-03T20:10:00Z"),
  trade1: utc("2026-12-03T21:00:00Z"),
  trade2: utc("2026-12-03T22:00:00Z"),
  windowOpen: utc("2026-12-04T00:00:00Z"),
  checkpoint: utc("2026-12-04T00:10:00Z"),
  windowClose: utc("2026-12-04T01:00:00Z"),
} as const;

/** The approved top-up and the commitment entitlement: exactly 10,000 MockUSDC. */
export const TOP_UP = 10_000n * UNIT;

/**
 * Calibrated, frozen fixture values (calibrated 2026-12-03 on Anvil 1.3.5, repeated across fresh chains).
 * The CLI asserts that what it measures still matches these.
 */
export const FROZEN = {
  /** Expected initial Supporting Capacity, approximately 16,000 MockUSDC. */
  initialSupportingCapacity: 16_000_000_000n,
  /** Active liquidity of the single LP position. Mirrors GpuOverflowFixtureConfig.LIQUIDITY. */
  liquidity: 1_341_415_998_051n,
  /** Requested MockUSDC output of the two ordinary market trades. */
  trade1Output: 5_900n * UNIT,
  trade2Output: 1_100n * UNIT,
  /** Measured MockUSTB exercise cost from the pre-exercise state. */
  measuredExerciseCost: 10_169_745_767n,
  /** Approved input cap (above the measured cost) and the later test cap (below it). */
  approvedInputCap: 10_250_000_000n,
  testInputCap: 10_100_000_000n,
} as const;

/** The fixed checkpoint decision for this slice. The workload-driven agent is later work. */
export const CHECKPOINT_DECISION = {
  decision: "request-top-up",
  source: "fixture input (no agent in this slice)",
} as const;

/** Deterministic Anvil accounts, one per role. Authority is established on-chain, not by this list. */
export const ACCOUNTS = {
  deployer: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  configurationAuthority: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  establishmentAuthority: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  registryAdmin: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  liquidityProvider: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  marketTrader: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  treasury: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
} as const;

export const LP_TICK_LOWER = -300;
export const LP_TICK_UPPER = 300;
export const TICK_Q = -240;
