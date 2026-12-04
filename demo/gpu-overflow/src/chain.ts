// Chain harness: Anvil lifecycle, deployment through the existing Standby forge scripts, authoritative reads,
// fixture-clock control and revert decoding. Holds no economic truth; everything is read back from the chain.

import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  concat,
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeErrorResult,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  getAbiItem,
  http,
  keccak256,
  toFunctionSelector,
  toHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";

import { ACCOUNTS, CLOCK, LP_TICK_LOWER, LP_TICK_UPPER } from "./fixture.ts";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/*//////////////////////////////////////////////////////////////
                              ABIS
//////////////////////////////////////////////////////////////*/

const abiCache = new Map<string, Abi>();

/**
 * Reads a Forge ABI artifact on first use, never at import. The CLI runs `forge build` before any run begins,
 * and a checkout with no `out/` directory must reach that build before an artifact is read.
 */
function loadAbi(contract: string): Abi {
  let abi = abiCache.get(contract);

  if (!abi) {
    const file = path.join(REPO_ROOT, "out", `${contract}.sol`, `${contract}.json`);
    abi = JSON.parse(readFileSync(file, "utf8")).abi as Abi;
    abiCache.set(contract, abi);
  }

  return abi;
}

export const ABIS = {
  get hook() {
    return loadAbi("StandbyHook");
  },
  get exerciseRouter() {
    return loadAbi("ExerciseRouter");
  },
  get perimeter() {
    return loadAbi("ActorAwareTestRouter");
  },
  get registry() {
    return loadAbi("EligibilityRegistry");
  },
  get token() {
    return loadAbi("MockUSTB");
  },
};

const WRAPPED_ERROR_ABI = [
  {
    type: "error",
    name: "WrappedError",
    inputs: [
      { name: "target", type: "address" },
      { name: "selector", type: "bytes4" },
      { name: "reason", type: "bytes" },
      { name: "details", type: "bytes" },
    ],
  },
] as const;

/*//////////////////////////////////////////////////////////////
                             TYPES
//////////////////////////////////////////////////////////////*/

export interface Addresses {
  poolManager: Address;
  ustb: Address;
  usdc: Address;
  registry: Address;
  swapPerimeter: Address;
  liquidityPerimeter: Address;
  hook: Address;
  exerciseRouter: Address;
}

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface SwapParams {
  zeroForOne: boolean;
  amountSpecified: bigint;
  sqrtPriceLimitX96: bigint;
}

export type Ctx = ReturnType<typeof makeContext>;

/*//////////////////////////////////////////////////////////////
                          ANVIL / FORGE
//////////////////////////////////////////////////////////////*/

export function makeContext(rpcUrl: string, addresses: Addresses) {
  const transport = http(rpcUrl);

  return {
    rpcUrl,
    addresses,
    pub: createPublicClient({ chain: foundry, transport }),
    test: createTestClient({ chain: foundry, mode: "anvil", transport }),
    wallet: createWalletClient({ chain: foundry, transport }),
  };
}

async function rpcAnswers(rpcUrl: string): Promise<boolean> {
  try {
    await createPublicClient({ chain: foundry, transport: http(rpcUrl, { retryCount: 0 }) }).getChainId();
    return true;
  } catch {
    return false;
  }
}

/** Starts a fresh Anvil node whose genesis precedes the first fixture event. Refuses an occupied port. */
export async function startAnvil(port: number): Promise<{ rpcUrl: string; stop: () => Promise<void> }> {
  const rpcUrl = `http://127.0.0.1:${port}`;

  if (await rpcAnswers(rpcUrl)) {
    throw new Error(`port ${port} already answers JSON-RPC; stop that node or pass --port`);
  }

  const child: ChildProcess = spawn("anvil", ["--port", String(port), "--timestamp", String(CLOCK.genesis)], {
    stdio: "ignore",
  });

  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));

  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error("anvil exited before accepting connections");
    if (await rpcAnswers(rpcUrl)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  if (!(await rpcAnswers(rpcUrl))) throw new Error("anvil did not start in time");

  return {
    rpcUrl,
    stop: async () => {
      child.kill("SIGTERM");
      await exited;
    },
  };
}

const ROLE_ENV = {
  STANDBY_CONFIGURATION_AUTHORITY: ACCOUNTS.configurationAuthority,
  STANDBY_ESTABLISHMENT_AUTHORITY: ACCOUNTS.establishmentAuthority,
  STANDBY_REGISTRY_ADMIN: ACCOUNTS.registryAdmin,
  STANDBY_LIQUIDITY_PROVIDER: ACCOUNTS.liquidityProvider,
  // The market trader is the ordinary trader; the treasury is both Beneficiary and exerciser.
  STANDBY_TRADER: ACCOUNTS.marketTrader,
  STANDBY_BENEFICIARY: ACCOUNTS.treasury,
  STANDBY_EXERCISE_AUTHORITY: ACCOUNTS.treasury,
};

function forge(args: string[], rpcUrl: string, env: Record<string, string>, broadcast: boolean): string {
  const full = ["script", ...args, "--rpc-url", rpcUrl];
  if (broadcast) full.push("--broadcast", "--unlocked", "--sender", ACCOUNTS.deployer);

  return execFileSync("forge", full, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...ROLE_ENV, ...env },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    // A script normally finishes in well under a minute. Bound it so a stalled broadcast (observed once: a
    // lost transaction left the rest queued behind a nonce gap) fails loudly instead of hanging the run.
    timeout: 300_000,
  });
}

function reported(log: string, label: string): Address {
  const match = log.match(new RegExp(`Standby ${label}:\\s+(0x[0-9a-fA-F]{40})`));
  if (!match) throw new Error(`deployment did not report an address for '${label}'`);
  return match[1] as Address;
}

function addressEnv(a: Addresses): Record<string, string> {
  return {
    STANDBY_POOL_MANAGER: a.poolManager,
    STANDBY_USTB: a.ustb,
    STANDBY_USDC: a.usdc,
    STANDBY_REGISTRY: a.registry,
    STANDBY_SWAP_PERIMETER: a.swapPerimeter,
    STANDBY_LIQUIDITY_PERIMETER: a.liquidityPerimeter,
    STANDBY_HOOK: a.hook,
    STANDBY_EXERCISE_ROUTER: a.exerciseRouter,
  };
}

/** Builds the artifacts, deploys with the canonical environment script, then bootstraps the GPU fixture. */
export function deployAndBootstrap(rpcUrl: string): Addresses {
  const deployLog = forge(["script/DeployDemoEnvironment.s.sol"], rpcUrl, {}, true);

  const addresses: Addresses = {
    poolManager: reported(deployLog, "PoolManager"),
    ustb: reported(deployLog, "MockUSTB"),
    usdc: reported(deployLog, "MockUSDC"),
    registry: reported(deployLog, "registry"),
    swapPerimeter: reported(deployLog, "swap perimeter"),
    liquidityPerimeter: reported(deployLog, "LP perimeter"),
    hook: reported(deployLog, "Hook"),
    exerciseRouter: reported(deployLog, "ExerciseRouter"),
  };

  forge(
    ["script/gpu/BootstrapGpuOverflow.s.sol", "--tc", "BootstrapGpuOverflow", "--sig", "bootstrapGpuOverflow()"],
    rpcUrl,
    addressEnv(addresses),
    true,
  );

  return addresses;
}

/** The service's own protected execution-quality boundary, taken from the existing demo parameter script. */
export function serviceSqrtPriceLimit(rpcUrl: string, addresses: Addresses): bigint {
  const log = forge(
    ["script/DemoActions.s.sol", "--sig", "printDemoParameters()"],
    rpcUrl,
    addressEnv(addresses),
    false,
  );
  const match = log.match(/STANDBY_PARAM sqrtPriceLimitX96\s+(\d+)/);
  if (!match) throw new Error("demo parameters did not report sqrtPriceLimitX96");
  return BigInt(match[1]);
}

/*//////////////////////////////////////////////////////////////
                         FIXTURE CLOCK
//////////////////////////////////////////////////////////////*/

/** Mines one empty block at exactly `timestamp` and checks the mined timestamp. */
export async function mineAt(ctx: Ctx, timestamp: bigint): Promise<bigint> {
  await ctx.test.setNextBlockTimestamp({ timestamp });
  await ctx.test.mine({ blocks: 1 });
  const block = await ctx.pub.getBlock();
  if (block.timestamp !== timestamp) throw new Error(`block mined at ${block.timestamp}, wanted ${timestamp}`);
  return block.timestamp;
}

export interface Broadcast {
  hash: Hex;
  status: "success" | "reverted";
  blockNumber: bigint;
  blockTimestamp: bigint;
  gasUsed: bigint;
}

const GAS = 15_000_000n;

/** Sends one transaction in a block mined at exactly `timestamp`, and checks the mined block timestamp. */
export async function sendAt(ctx: Ctx, timestamp: bigint, send: () => Promise<Hex>): Promise<Broadcast> {
  await ctx.test.setNextBlockTimestamp({ timestamp });
  const hash = await send();
  const receipt = await ctx.pub.waitForTransactionReceipt({ hash });
  const block = await ctx.pub.getBlock({ blockNumber: receipt.blockNumber });

  if (block.timestamp !== timestamp) throw new Error(`tx ${hash} mined at ${block.timestamp}, wanted ${timestamp}`);

  return {
    hash,
    status: receipt.status,
    blockNumber: receipt.blockNumber,
    blockTimestamp: block.timestamp,
    gasUsed: receipt.gasUsed,
  };
}

/**
 * The `block.timestamp` an `eth_call` simulation actually observes, read with a timestamp-returning probe. Pass
 * `blockNumber` to probe a simulation pinned to that block; omitted, the probe runs against the node's default.
 */
export async function simulationTimestamp(ctx: Ctx, blockNumber?: bigint): Promise<bigint> {
  const probe = "0x00000000000000000000000000000000000071ed" as Address;
  // TIMESTAMP; PUSH1 0; MSTORE; PUSH1 32; PUSH1 0; RETURN
  const result = await ctx.pub.call({
    to: probe,
    stateOverride: [{ address: probe, code: "0x4260005260206000f3" }],
    ...(blockNumber === undefined ? {} : { blockNumber }),
  });
  return BigInt(result.data ?? "0x0");
}

/*//////////////////////////////////////////////////////////////
                         TRANSACTIONS
//////////////////////////////////////////////////////////////*/

export function sendSwap(ctx: Ctx, from: Address, key: PoolKey, params: SwapParams, timestamp: bigint) {
  return sendAt(ctx, timestamp, () =>
    ctx.wallet.writeContract({
      account: from,
      chain: foundry,
      address: ctx.addresses.swapPerimeter,
      abi: ABIS.perimeter,
      functionName: "swap",
      args: [key, params, "0x"],
      gas: GAS,
    }),
  );
}

export function swapCalldata(key: PoolKey, params: SwapParams): Hex {
  return encodeFunctionData({ abi: ABIS.perimeter, functionName: "swap", args: [key, params, "0x"] });
}

/*//////////////////////////////////////////////////////////////
                     SIMULATION AND REVERT DECODING
//////////////////////////////////////////////////////////////*/

export type Simulation =
  | { ok: true; data: Hex }
  | { ok: false; data: Hex | undefined; message: string };

function revertDataOf(error: unknown): Hex | undefined {
  let current: any = error;
  while (current) {
    if (typeof current.data === "string" && current.data.startsWith("0x")) return current.data as Hex;
    current = current.cause;
  }
  return undefined;
}

/**
 * An `eth_call` from `from`. Simulation only: nothing is mined and no state changes. Pass `blockNumber` to pin the
 * call to that block's state and timestamp.
 */
export async function simulate(ctx: Ctx, from: Address, to: Address, data: Hex, blockNumber?: bigint): Promise<Simulation> {
  try {
    const result = await ctx.pub.call({ account: from, to, data, gas: GAS, ...(blockNumber === undefined ? {} : { blockNumber }) });
    return { ok: true, data: result.data ?? "0x" };
  } catch (error) {
    return { ok: false, data: revertDataOf(error), message: (error as Error).message.split("\n")[0] };
  }
}

export interface DecodedBackingRejection {
  wrapperTarget: Address;
  wrapperSelector: Hex;
  wrapperDetails: Hex;
  innerName: string;
  prospectiveCapacity: bigint;
  obligation: bigint;
}

/** Decodes the v4 `WrappedError` around a Hook callback failure and the inner Standby error. */
export function decodeBackingRejection(data: Hex): DecodedBackingRejection {
  const outer = decodeErrorResult({ abi: WRAPPED_ERROR_ABI, data });
  const [target, selector, reason, details] = outer.args as [Address, Hex, Hex, Hex];
  const inner = decodeErrorResult({ abi: ABIS.hook, data: reason });
  const [prospectiveCapacity, obligation] = inner.args as [bigint, bigint];

  return {
    wrapperTarget: target,
    wrapperSelector: selector,
    wrapperDetails: details,
    innerName: inner.errorName,
    prospectiveCapacity,
    obligation,
  };
}

export const beforeSwapSelector = () =>
  toFunctionSelector(getAbiItem({ abi: ABIS.hook, name: "beforeSwap" }) as any);
export const HOOK_CALL_FAILED_SELECTOR = toFunctionSelector("HookCallFailed()");

/*//////////////////////////////////////////////////////////////
                     AUTHORITATIVE READS
//////////////////////////////////////////////////////////////*/

const POOLS_SLOT = 6n;
const TICKS_OFFSET = 4n;
const LIQUIDITY_OFFSET = 3n;
const MASK_160 = (1n << 160n) - 1n;
const MASK_128 = (1n << 128n) - 1n;

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

function stateSlotOf(poolId: Hex): bigint {
  return BigInt(keccak256(concat([poolId, toHex(POOLS_SLOT, { size: 32 })])));
}

async function word(ctx: Ctx, slot: bigint): Promise<bigint> {
  const value = await ctx.pub.getStorageAt({ address: ctx.addresses.poolManager, slot: toHex(slot, { size: 32 }) });
  return BigInt(value ?? "0x0");
}

/** slot0 and active liquidity read straight from the PoolManager's storage, as `StateLibrary` does. */
export async function readPool(ctx: Ctx, poolId: Hex) {
  const base = stateSlotOf(poolId);
  const slot0 = await word(ctx, base);
  const rawTick = Number((slot0 >> 160n) & 0xffffffn);

  return {
    sqrtPriceX96: slot0 & MASK_160,
    tick: rawTick >= 0x800000 ? rawTick - 0x1000000 : rawTick,
    liquidity: (await word(ctx, base + LIQUIDITY_OFFSET)) & MASK_128,
  };
}

export async function readTickLiquidity(ctx: Ctx, poolId: Hex, tick: number) {
  const mapping = toHex(stateSlotOf(poolId) + TICKS_OFFSET, { size: 32 });
  const slot = BigInt(keccak256(encodePacked(["int256", "bytes32"], [BigInt(tick), mapping])));
  const value = await word(ctx, slot);

  // liquidityNet is the signed upper 128 bits.
  const net = value >> 128n;
  return { gross: value & MASK_128, net: net >= 1n << 127n ? net - (1n << 128n) : net };
}

const read = <T,>(ctx: Ctx, address: Address, abi: Abi, functionName: string, args: unknown[] = []) =>
  ctx.pub.readContract({ address, abi, functionName, args }) as Promise<T>;

export const balanceOf = (ctx: Ctx, token: Address, account: Address) =>
  read<bigint>(ctx, token, ABIS.token, "balanceOf", [account]);

export const allowance = (ctx: Ctx, token: Address, owner: Address, spender: Address) =>
  read<bigint>(ctx, token, ABIS.token, "allowance", [owner, spender]);

export const hookRead = <T,>(ctx: Ctx, functionName: string, args: unknown[] = []) =>
  read<T>(ctx, ctx.addresses.hook, ABIS.hook, functionName, args);

export interface Commitment {
  serviceId: Hex;
  beneficiary: Address;
  exercisableFrom: bigint;
  exerciseAuthority: Address;
  validUntil: bigint;
  originalEntitlement: bigint;
  remainingEntitlement: bigint;
}

export interface Service {
  poolKey: PoolKey;
  registry: Address;
  protectedZeroForOne: boolean;
  tickQ: number;
  tickO: number;
  configured: boolean;
  exerciseRouter: Address;
  establishmentAuthority: Address;
}

/**
 * The economic state two moments are compared on: pool, authoritative capacity and obligation, and the token
 * balances a funding attempt could change. Excludes block identity, so an unchanged state compares equal.
 */
export async function readEconomy(ctx: Ctx, poolId: Hex, commitmentId?: bigint) {
  const { ustb, usdc, poolManager } = ctx.addresses;
  const { treasury, marketTrader } = ACCOUNTS;

  return {
    pool: await readPool(ctx, poolId),
    supportingCapacity: await hookRead<bigint>(ctx, "supportingCapacity"),
    obligation: await hookRead<bigint>(ctx, "aggregateObligation"),
    nextCommitmentId: await hookRead<bigint>(ctx, "nextCommitmentId"),
    commitment:
      commitmentId === undefined ? null : await hookRead<Commitment>(ctx, "commitment", [commitmentId]),
    commitmentObligation:
      commitmentId === undefined ? null : await hookRead<bigint>(ctx, "commitmentObligation", [commitmentId]),
    balances: {
      treasuryUstb: await balanceOf(ctx, ustb, treasury),
      treasuryUsdc: await balanceOf(ctx, usdc, treasury),
      traderUstb: await balanceOf(ctx, ustb, marketTrader),
      traderUsdc: await balanceOf(ctx, usdc, marketTrader),
      poolManagerUstb: await balanceOf(ctx, ustb, poolManager),
      poolManagerUsdc: await balanceOf(ctx, usdc, poolManager),
    },
  };
}

export type Economy = Awaited<ReturnType<typeof readEconomy>>;

/** Stable JSON for equality checks and evidence files (bigints as decimal strings). */
export const json = (value: unknown, space?: number) =>
  JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v), space);

export const sameJson = (a: unknown, b: unknown) => json(a) === json(b);

/** Decodes a packed v4 `BalanceDelta` (amount0 in the high 128 bits, amount1 in the low 128). */
export function decodeBalanceDelta(packed: bigint) {
  const signed = BigInt.asIntN(256, packed);
  return { amount0: signed >> 128n, amount1: BigInt.asIntN(128, signed) };
}

export { LP_TICK_LOWER, LP_TICK_UPPER };
