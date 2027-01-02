import * as K from "@solana/kit";
import { getCreateAccountInstruction } from "@solana-program/system";
import {
  DynamicBondingCurveClient,
  deriveDbcPoolAddress,
  getPoolConfigDecoder,
  getVirtualPoolDecoder,
  deriveDammV2PoolAddress,
  DAMM_V2_MIGRATION_FEE_ADDRESS,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { base58, base64 } from "@scure/base";
import {
  DBC,
  SOL,
  DAMM,
  inspect,
  digest,
  encodeDraft,
  decodeRecord,
  reserve,
  metadataURI,
  type Passport,
  type Draft,
} from "./policy";
import {
  development,
  networks,
  loader,
  assertNetwork,
  plan,
  registered,
  type Network,
  type Registry,
} from "./chain";

const sys = K.address("Sysvar1nstructions1111111111111111111111111");
export const asKey = (value: string) => K.address(value);
export const read = { encoding: "base64", commitment: "confirmed" } as const;
import { SwapMode } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { getPoolDecoder } from "@meteora-ag/cp-amm-sdk";
export const budget = (cu: number): K.Instruction => ({
  programAddress: asKey("ComputeBudget111111111111111111111111111111"),
  data: Uint8Array.of(2, cu, cu >> 8, cu >> 16, cu >> 24),
});
export async function readRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (
        i === 2 ||
        !(e instanceof Error) ||
        !/fetch|network|timeout|429|50[0234]|busy|rate limit/i.test(e.message)
      )
        throw e;
      await new Promise((r) => setTimeout(r, (i + 1) * 1200));
    }
  }
}

export const makeRpc = (network: Network) => K.createSolanaRpc(networks[network].url);
export type LaunchRPC = ReturnType<typeof makeRpc>;
export async function cluster(rpc: LaunchRPC, network: Network) {
  assertNetwork(network, await rpc.getGenesisHash().send());
}
export function checkGuard(
  registry: Registry,
  app: AccountInfo | null | undefined,
  code: AccountInfo | null | undefined,
) {
  const { deployment } = registry;
  if (
    !app ||
    base64.decode(app.data[0])[0] !== 2 ||
    !app.executable ||
    app.owner !== loader ||
    base58.encode(base64.decode(app.data[0]).slice(4)) !== deployment.programData ||
    code?.owner !== loader
  )
    throw Error("Lamoo program account mismatch");
  const b = base64.decode(code.data[0]);
  if (
    b.length < 45 + deployment.bytes ||
    b[0] !== 3 ||
    (deployment.authority &&
      (b[12] !== 1 || base58.encode(b.slice(13, 45)) !== deployment.authority)) ||
    digest(b.slice(45, 45 + deployment.bytes)) !== deployment.hash ||
    b.slice(45 + deployment.bytes).some(Boolean)
  )
    throw Error("The deployed program changed. Review the new version first.");
}
export type AccountInfo = {
  data: readonly [string, string];
  owner: string;
  executable: boolean;
  lamports: bigint;
};
export function validateCurve(
  registry: Registry,
  index: number,
  conf: AccountInfo | null | undefined,
) {
  const p = registry.profiles[index]!;
  if (!conf || conf.owner !== DBC || digest(base64.decode(conf.data[0])) !== p.hash)
    throw Error("Pool configuration does not match the Lean profile");
  const c = getPoolConfigDecoder().decode(base64.decode(conf.data[0]));
  const v = c.creatorLiquidityVestingInfo,
    f = c.poolFees.baseFee;
  if (
    c.quoteMint !== SOL ||
    (registry.network === "mainnet" &&
      (c.feeClaimer !== plan.owner ||
        c.leftoverReceiver !== plan.owner ||
        c.creatorTradingFeePercentage !== 100 ||
        c.poolCreationFee !== 0n)) ||
    c.tokenType !== 0 ||
    c.tokenUpdateAuthority !== 1 ||
    c.tokenDecimal !== 6 ||
    c.fixedTokenSupplyFlag !== 1 ||
    c.preMigrationTokenSupply !== BigInt(p.supply) * 1000000n ||
    c.postMigrationTokenSupply !== c.preMigrationTokenSupply ||
    c.migrationOption !== 1 ||
    c.migrationFeeOption !== 6 ||
    c.migrationQuoteThreshold !== BigInt(p.threshold) ||
    c.poolFees.dynamicFee.initialized ||
    c.migratedDynamicFee ||
    c.migratedPoolFeeBps !== p.fee ||
    f.cliffFeeNumerator !== BigInt(p.fee) * 100000n ||
    f.firstFactor ||
    c.creatorPermanentLockedLiquidityPercentage !== p.permanent ||
    v.cliffDurationFromMigrationTime !== p.cliff ||
    v.frequency !== p.frequency ||
    v.numberOfPeriods !== p.periods ||
    (p.periods &&
      (v.vestingPercentage !== 100 - p.permanent || v.bpsPerPeriod * p.periods !== 10000)) ||
    (!p.periods && c.creatorLiquidityPercentage !== 100 - p.permanent)
  )
    throw Error("The decoded account does not meet the certified terms");
  return c;
}

export function marketApi(
  registry: Registry = development,
  rpc: LaunchRPC = makeRpc(registry.network),
) {
  const { network, profiles, deployment } = registry;
  const program = asKey(deployment.program),
    client = new DynamicBondingCurveClient(rpc);
  const extra = network === "mainnet" ? [asKey(plan.registry)] : [];
  async function verified(index: number) {
    const p = profiles[index]!;
    if (!p?.address) throw Error("Curve registration is pending");
    const [
      {
        value: [conf, app, code, reg],
      },
    ] = await Promise.all([
      rpc
        .getMultipleAccounts(
          [asKey(p.address), program, asKey(deployment.programData), ...extra],
          read,
        )
        .send(),
      cluster(rpc, network),
    ]);
    if (
      network === "mainnet" &&
      (!reg ||
        reg.owner !== program ||
        registered(base64.decode(reg.data[0])).profiles[index]?.address !== p.address)
    )
      throw Error("Curve does not match the current on-chain directory");
    checkGuard(registry, app, code);
    return validateCurve(registry, index, conf);
  }
  async function loadRecord(id: string) {
    const { value } = await rpc.getAccountInfo(asKey(id), read).send();
    if (!value || value.owner !== program) throw Error("Unknown Lamoo " + network + " passport");
    const p = decodeRecord(id, base64.decode(value.data[0]), registry);
    if (p.phase === 1 && value.lamports < BigInt(reserve + p.bounty))
      throw Error("Bounty balance mismatch");
    return p;
  }
  async function listRecords() {
    const rows: readonly {
      pubkey: string;
      account: { owner: string; data: readonly [string, string] };
    }[] =
      network === "mainnet"
        ? await fetch("/api/launch-meta?network=mainnet&directory=1").then((r) => {
            if (!r.ok)
              throw Error("Mainnet directory is unavailable. Open a passport by address or retry.");
            return r.json();
          })
        : await rpc.getProgramAccounts(program, { ...read, filters: [{ dataSize: 224n }] }).send();
    return rows
      .flatMap(({ pubkey, account }) => {
        try {
          if (account.owner !== program || !K.isAddress(pubkey)) return [];
          return [decodeRecord(pubkey, base64.decode(account.data[0]), registry)];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.opened - a.opened);
  }
  type Actor = K.TransactionSigner;
  const ro = (v: string) => ({ address: asKey(v), role: K.AccountRole.READONLY });
  const rw = (v: string) => ({ address: asKey(v), role: K.AccountRole.WRITABLE });
  const sig = (signer: Actor) => ({
    address: signer.address,
    role: K.AccountRole.WRITABLE_SIGNER,
    signer,
  });
  function guard(
    data: Uint8Array,
    ...accounts: (ReturnType<typeof ro> | ReturnType<typeof sig>)[]
  ): K.Instruction {
    return { programAddress: program, accounts, data };
  }
  async function propose(d: Draft, w: Actor, account: Actor) {
    inspect(d, registry);
    return [
      getCreateAccountInstruction({
        payer: w,
        newAccount: account,
        space: 224n,
        lamports: BigInt(reserve + d.bounty),
        programAddress: program,
      }),
      guard(
        encodeDraft(d),
        sig(account),
        sig(w),
        ro(profiles[d.profile]!.address),
        ...extra.map(ro),
      ),
    ];
  }
  function claim(p: Passport, w: Actor, rule: number) {
    if (
      p.phase !== 1 ||
      p.owner === w.address ||
      !Number.isInteger(rule) ||
      rule < 0 ||
      rule > 3 ||
      !(p.mask & (1 << rule))
    )
      throw Error("A different signer and a failed rule are required");
    return [guard(Uint8Array.of(2, rule), rw(p.id), sig(w))];
  }
  function retire(p: Passport, w: Actor) {
    if (p.phase !== 1 || p.owner !== w.address || p.mask)
      throw Error("Only a passing proposal can be retired by its creator");
    return [guard(Uint8Array.of(4), rw(p.id), sig(w))];
  }
  async function launch(p: Passport, w: Actor, mint: Actor) {
    if (p.phase !== 1 || p.owner !== w.address || inspect(p, registry).mask)
      throw Error("Creator and passing proposal required");
    const config = asKey(profiles[p.profile]!.address);
    const tx = await client.creator.createPool({
      payer: w,
      baseMint: mint,
      config,
      poolCreator: w,
      name: p.name,
      symbol: p.symbol,
      uri: metadataURI(p.id, network),
    });
    return [
      ...tx.instructions,
      guard(Uint8Array.of(3), rw(p.id), sig(w), ro(config), ro(sys), ...extra.map(ro)),
    ];
  }
  async function poolState(p: Passport) {
    if (!p.mint || !p.pool || p.phase !== 3) throw Error("No pool yet");
    const config = asKey(profiles[p.profile]!.address),
      mint = asKey(p.mint);
    const pool = await deriveDbcPoolAddress(asKey(SOL), mint, config);
    if (pool !== p.pool) throw Error("Unexpected pool address");
    const {
      value: [account, token],
    } = await rpc.getMultipleAccounts([pool, mint], read).send();
    if (
      !account ||
      account.owner !== DBC ||
      !token ||
      token.owner !== "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
    )
      throw Error("Unexpected pool or token program");
    const t = base64.decode(token.data[0]),
      s = new DataView(t.buffer, t.byteOffset, t.length);
    const supply = s.getBigUint64(36, true);
    if (
      s.getUint32(0, true) ||
      s.getUint32(46, true) ||
      t[44] !== 6 ||
      supply > BigInt(profiles[p.profile]!.supply) * 1_000_000n
    )
      throw Error("Mint cap or authority mismatch");
    const v = getVirtualPoolDecoder().decode(base64.decode(account.data[0]));
    const a = v.poolState;
    if (a.config !== config || a.baseMint !== mint)
      throw Error("Pool terms do not match the passport");
    return { v, supply, pool };
  }

  async function trade(m: Market, c: Config, w: Actor, sell: boolean, input: bigint) {
    if (m.v.poolState.isMigrated || m.v.poolState.quoteReserve >= c.migrationQuoteThreshold)
      throw Error("This curve has closed");
    if (input <= 0n || input > (sell ? c.preMigrationTokenSupply : c.migrationQuoteThreshold * 2n))
      throw Error("Enter a positive amount within the curve limit");
    const swapMode = SwapMode.PartialFill;
    const q = client.pool.swapQuote2({
      virtualPool: m.v,
      config: c,
      swapBaseForQuote: sell,
      amountIn: input,
      slippageBps: 50,
      currentPoint: BigInt(Math.floor(Date.now() / 1000)),
      swapMode,
    });
    if (!q.minimumAmountOut || q.minimumAmountOut <= 0n) throw Error("Minimum output is zero");
    const { instructions } = await client.pool.swap2({
      amountIn: input,
      minimumAmountOut: q.minimumAmountOut,
      swapMode,
      swapBaseForQuote: sell,
      owner: w,
      payer: w,
      pool: m.pool,
      referralTokenAccount: null,
    });
    return { q, instructions };
  }
  async function migrate(m: Market, c: Config, w: Actor) {
    if (m.v.poolState.isMigrated || m.v.poolState.quoteReserve < c.migrationQuoteThreshold)
      throw Error("Migration requires a completed curve");
    const r = await client.migration.migrateToDammV2({ payer: w, pool: m.pool });
    return [budget(950000), ...r.instructions];
  }
  async function destination(m: Market) {
    const mint = m.v.poolState.baseMint;
    const id = await deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[6]!, mint, asKey(SOL));
    const { value } = await rpc.getAccountInfo(id, read).send();
    if (value?.owner !== DAMM || !m.v.poolState.isMigrated)
      throw Error("Destination is not confirmed yet");
    const d = getPoolDecoder().decode(base64.decode(value.data[0]));
    if (d.tokenAMint !== mint || d.tokenBMint !== SOL || !d.liquidity)
      throw Error("Unexpected DAMM v2 pair or missing liquidity");
    if (!d.permanentLockLiquidity || d.permanentLockLiquidity > d.liquidity)
      throw Error("Unexpected permanent liquidity.");
    return { id, d };
  }
  async function evidence(p: Passport) {
    const [config, market] = await Promise.all([
      verified(p.profile),
      p.phase === 3 ? poolState(p) : undefined,
    ]);
    const damm = market?.v.poolState.isMigrated ? await destination(market) : undefined;
    if (damm) {
      const b = new Uint8Array(damm.d.poolFees.baseFee.baseFeeInfo.data);
      if (
        new DataView(b.buffer).getBigUint64(0, true) !==
          BigInt(config.migratedPoolFeeBps) * 100000n ||
        damm.d.poolFees.dynamicFee.initialized
      )
        throw Error("DAMM v2 fee does not match this profile");
    }
    return { config, market, damm };
  }

  return {
    rpc,
    registry,
    client,
    verified,
    loadRecord,
    listRecords,
    propose,
    claim,
    retire,
    launch,
    poolState,
    trade,
    migrate,
    destination,
    evidence,
  };
}
export type MarketApi = ReturnType<typeof marketApi>;
export type Market = Awaited<ReturnType<MarketApi["poolState"]>>;
export type Config = ReturnType<typeof validateCurve>;
