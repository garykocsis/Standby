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
  /** Vendor payment block (fixture clock), one minute after the exercise at the checkpoint. */
  vendorPayment: utc("2026-12-04T00:11:00Z"),
  /**
   * Simulated vendor credit acknowledgment and dispatch (scenario time; nothing is mined). The checkpoint plus the
   * overflow option's 5-minute crediting allowance.
   */
  creditAck: utc("2026-12-04T00:15:00Z"),
  /** Image delivery deadline (6:00 a.m. ET). Completion exactly at the deadline is on time. */
  deliveryDeadline: utc("2026-12-04T11:00:00Z"),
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

/*//////////////////////////////////////////////////////////////
                  OPERATIONS SCENARIO INPUTS (R3)
//////////////////////////////////////////////////////////////*/

/** The night's job and the preapproved overflow plan it runs under. */
export const JOB = {
  jobId: "gpu-overflow-job-2026-12-03",
  planId: "gpu-overflow-plan-v1",
} as const;

/** The evening checkpoint every decision case and both funding runs use. */
export const EVENING_CHECKPOINT = {
  jobId: JOB.jobId,
  planId: JOB.planId,
  at: CLOCK.checkpoint,
  deliveryDeadline: CLOCK.deliveryDeadline,
  approvedTopUp: TOP_UP,
} as const;

/**
 * The afternoon forecast. Scenario input only: it explains why treasury secured capacity at admission (20:10 UTC).
 * The evening decision does not read it.
 */
export const AFTERNOON_FORECAST = {
  at: CLOCK.admit,
  note: "second-pass rate trending up across merchants; internal GPUs may not finish by delivery",
  action: "secure execution capacity for the approved 10,000 MockUSDC top-up",
} as const;

/**
 * Aggregate evening workload at the checkpoint, for one company serving several merchants on shared internal GPUs.
 * Whole images, basis points, image-equivalents per minute, integer UTC seconds.
 */
export interface Workload {
  remainingImages: bigint;
  reprocessingBps: bigint;
  internalThroughputPerMinute: bigint;
}

/** The approved vendor overflow option at the checkpoint. Credits are whole simulated dollars. */
export interface OverflowOption {
  vendorId: string;
  available: boolean;
  creditingSeconds: bigint;
  provisioningSeconds: bigint;
  throughputPerMinute: bigint;
  requiredCreditUsd: bigint;
  existingCreditUsd: bigint;
  /** Simulated credit dollars per whole MockUSDC. */
  creditUsdPerMockUsdc: bigint;
}

export const VENDOR = {
  vendorId: "sim-gpu-vendor",
  /** Anvil account index 7. Holds no role elsewhere in the fixture. */
  depositAddress: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
  /** Anvil account index 8, for the wrong-recipient guard check only. */
  wrongRecipient: "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f",
} as const;

export const APPROVED_OVERFLOW_OPTION: OverflowOption = {
  vendorId: VENDOR.vendorId,
  available: true,
  creditingSeconds: 5n * 60n,
  provisioningSeconds: 10n * 60n,
  throughputPerMinute: 500n,
  requiredCreditUsd: 12_000n,
  existingCreditUsd: 2_000n,
  creditUsdPerMockUsdc: 1n,
};

const internal = (remainingImages: bigint): Workload => ({
  remainingImages,
  reprocessingBps: 1_000n,
  internalThroughputPerMinute: 1_000n,
});

/**
 * Decision cases run through the same decision function. `expect` values are restated from the session prompt as
 * an independent oracle, not computed by the decision code.
 */
export const WORKLOAD_CASES = {
  overflow: {
    workload: internal(650_000n),
    option: APPROVED_OVERFLOW_OPTION,
    expect: {
      kind: "request-top-up",
      totalWork: 715_000n,
      internalOnlyCompletion: "2026-12-04T12:05:00Z",
      excess: 65_000n,
      internalBatchCompletion: "2026-12-04T11:00:00Z",
      overflowCompletion: "2026-12-04T02:35:00Z",
    },
  },
  lighter: {
    workload: internal(550_000n),
    option: APPROVED_OVERFLOW_OPTION,
    expect: { kind: "stay-internal", totalWork: 605_000n, internalOnlyCompletion: "2026-12-04T10:15:00Z" },
  },
  /** 590,909 images + ceil(59,090.9) = 59,091 second passes = exactly 650,000 image-equivalents. */
  "exact-deadline": {
    workload: internal(590_909n),
    option: APPROVED_OVERFLOW_OPTION,
    expect: { kind: "stay-internal", totalWork: 650_000n, internalOnlyCompletion: "2026-12-04T11:00:00Z" },
  },
  unavailable: {
    workload: internal(650_000n),
    option: { ...APPROVED_OVERFLOW_OPTION, available: false },
    expect: { kind: "hold", totalWork: 715_000n, internalOnlyCompletion: "2026-12-04T12:05:00Z" },
  },
} as const;

export type WorkloadCase = keyof typeof WORKLOAD_CASES;

/*//////////////////////////////////////////////////////////////
                         VENDOR INTENT (R4)
//////////////////////////////////////////////////////////////*/

/**
 * An exact-amount vendor deposit intent. Session 03's vendor simulator issues and acknowledges this same shape.
 * Treasury verifies every field against its approved intent before either funding path runs.
 */
export interface VendorIntent {
  intentId: string;
  jobId: string;
  vendorId: string;
  chainId: number;
  token: `0x${string}`;
  recipient: `0x${string}`;
  amount: bigint;
}

export const VENDOR_INTENT_ID = "sim-gpu-vendor-intent-0001";

/** The deterministic fixture intent. The MockUSDC address comes from the deployment the run is bound to. */
export function fixtureVendorIntent(mockUsdc: `0x${string}`): VendorIntent {
  return {
    intentId: VENDOR_INTENT_ID,
    jobId: JOB.jobId,
    vendorId: VENDOR.vendorId,
    chainId: 31337,
    token: mockUsdc,
    recipient: VENDOR.depositAddress,
    amount: TOP_UP,
  };
}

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

/**
 * Anvil's public default test mnemonic and the treasury's HD index (m/44'/60'/0'/0/6). The settlement executor derives
 * the treasury's local signer from these and checks the derived address against the approved treasury. Test-only
 * material: the derived key is never written to a job record or printed.
 */
export const ANVIL_TEST_MNEMONIC = "test test test test test test test test test test test junk";
export const TREASURY_HD_INDEX = 6;

export const LP_TICK_LOWER = -300;
export const LP_TICK_UPPER = 300;
export const TICK_Q = -240;
