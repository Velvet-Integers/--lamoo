import * as K from "@solana/kit";
import {
  getCreateAccountWithSeedInstruction,
  getAllocateWithSeedInstruction,
  getTransferSolInstruction,
} from "@solana-program/system";
import * as M from "@meteora-ag/dynamic-bonding-curve-sdk";
import { base58, base64 } from "@scure/base";
import { production, plan, loader, registered, type Registry } from "./chain";
import { SOL, digest, names } from "./policy";
import {
  asKey,
  checkGuard,
  cluster,
  budget,
  validateCurve,
  read,
  type AccountInfo,
  type LaunchRPC,
} from "./net";
import image from "./guard-image.json";
const program = asKey(plan.program),
  buffer = asKey(plan.buffer),
  book = asKey(plan.registry);
const operator = asKey(plan.owner),
  ldr = asKey(loader);
export const elf = base64.decode(image.elf);
const stride = 900;
const chunks = Math.ceil(elf.length / stride);
export const steps = chunks + 5;
const rentSizes = [image.bytes + 37, 36, image.bytes + 45, 128, 1048] as const;
const sys = "11111111111111111111111111111111";
type Existing = AccountInfo | null | undefined;
const info = (x: Existing) => (x ? base64.decode(x.data[0]) : new Uint8Array());
function available(a: Existing) {
  if (!a) return true;
  return a.owner === sys && !a.executable && info(a).length === 0;
}
const attach = (address: K.Address, role: K.AccountRole) => ({ address, role });
const rw = (address: K.Address) => attach(address, K.AccountRole.WRITABLE);
const ro = (key: string) => attach(asKey(key), K.AccountRole.READONLY);
const authority = (signer: K.TransactionSigner) => ({
  address: signer.address,
  signer,
  role: K.AccountRole.WRITABLE_SIGNER,
});
const encode = (...v: number[]) => Uint8Array.from(v.flatMap((n) => [n, n >> 8, n >> 16, n >> 24]));
const call = (accounts: K.AccountMeta[], data: Uint8Array): K.Instruction => ({
  accounts,
  programAddress: ldr,
  data,
});

export async function checkArtifact() {
  if (elf.length !== image.bytes || digest(elf) !== image.hash)
    throw Error("Unexpected guard image.");
  for (const [name, seed] of Object.entries(plan.seed)) {
    const expected = await K.createAddressWithSeed({
      baseAddress: operator,
      programAddress: name === "registry" ? program : ldr,
      seed,
    });
    if (expected !== plan[name as keyof typeof plan.seed])
      throw Error("Incorrect deployment address.");
  }
  const [data] = await K.getProgramDerivedAddress({
    programAddress: ldr,
    seeds: [base58.decode(program)],
  });
  if (data !== plan.programData) throw Error("Unexpected program data address.");
}
function allocate(
  w: K.TransactionSigner,
  kind: keyof typeof plan.seed,
  space: number,
  rent: bigint,
  existing: Existing,
): K.Instruction[] {
  const args = {
    base: w.address,
    baseAccount: w,
    seed: plan.seed[kind],
    space,
    newAccount: asKey(plan[kind]),
    programAddress: kind === "registry" ? program : ldr,
  };
  if (!available(existing)) throw Error("Deployment account already in use.");
  if (!existing) return [getCreateAccountWithSeedInstruction({ ...args, payer: w, amount: rent })];
  // The address can receive unsolicited transfers before setup.
  return [
    ...(existing.lamports < rent
      ? [
          getTransferSolInstruction({
            source: w,
            destination: args.newAccount,
            amount: rent - existing.lamports,
          }),
        ]
      : []),
    getAllocateWithSeedInstruction(args),
  ];
}

export async function activation(rpc: LaunchRPC) {
  await Promise.all([cluster(rpc, "mainnet"), checkArtifact()]);
  const {
    value: [payer, app, data, buf, reg, dbc, damm, fee],
  } = await rpc
    .getMultipleAccounts(
      [
        operator,
        program,
        asKey(plan.programData),
        buffer,
        book,
        M.DYNAMIC_BONDING_CURVE_PROGRAM_ID,
        M.DAMM_V2_PROGRAM_ID,
        M.DAMM_V2_MIGRATION_FEE_ADDRESS[6]!,
      ],
      { ...read, commitment: "finalized" },
    )
    .send();
  if (!dbc?.executable || !damm?.executable || fee?.owner !== M.DAMM_V2_PROGRAM_ID)
    throw Error("Cannot validate Meteora programs and fee configuration.");
  let stage = 0,
    registry = production;
  const balance = payer?.lamports ?? 0n;
  if (!available(app)) {
    checkGuard(production, app, data);
    stage = chunks + 2;
    if (!available(reg)) {
      if (reg?.owner !== program) throw Error("Incorrect directory owner");
      registry = registered(info(reg));
      const filled = registry.profiles.filter((x) => x.address);
      if (!filled.length || filled.some((p, i) => p !== registry.profiles[i]))
        throw Error("Unexpected registration order.");
      const { value } = await rpc
        .getMultipleAccounts(
          filled.map((p) => asKey(p.address)),
          { ...read, commitment: "finalized" },
        )
        .send();
      filled.forEach((_, i) => validateCurve(registry, i, value[i]));
      stage += filled.length;
    }
  } else if (!available(buf)) {
    const raw = info(buf);
    if (
      buf?.owner !== ldr ||
      raw.length !== 37 + elf.length ||
      new DataView(raw.buffer, raw.byteOffset).getUint32(0, true) !== 1 ||
      raw[4] !== 1 ||
      base58.encode(raw.slice(5, 37)) !== operator
    )
      throw Error("Wrong upload buffer or authority.");
    stage = 1;
    for (let i = 0; i < chunks; i++) {
      const bytes = elf.slice(i * stride, (i + 1) * stride);
      if (!bytes.every((x, j) => raw[37 + i * stride + j] === x)) break;
      stage++;
    }
  }
  const i = stage - chunks - 2;
  const title =
    stage === 0
      ? "Create upload buffer"
      : stage <= chunks
        ? "Write guard " + stage + " / " + chunks
        : stage === chunks + 1
          ? "Deploy and verify guard"
          : stage === steps
            ? "Mainnet active"
            : "Register " + names[i] + " · " + plan.profiles[i]!.threshold / 1e9 + " SOL";
  return { stage, title, registry, balance, app, buf, reg, ready: stage === steps };
}
export type Activation = Awaited<ReturnType<typeof activation>>;
export async function estimate(rpc: LaunchRPC, status: Activation) {
  const rents = await Promise.all(
    rentSizes.map((n) =>
      rpc.getMinimumBalanceForRentExemption(BigInt(n), { commitment: "confirmed" }).send(),
    ),
  );
  const [b, p, d, r, c] = [rents[0]!, rents[1]!, rents[2]!, rents[3]!, rents[4]!];
  const { stage } = status;
  const remain = steps - stage;
  const count = Math.min(3, remain);
  const charges = stage < chunks + 2 ? p + d - (stage > 0 ? b : 0n) : 0n;
  const base = charges + (count === 3 ? r : 0n) + c * BigInt(count);
  const { value: bh } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = K.pipe(
    K.createTransactionMessage({ version: 0 }),
    (m) => K.setTransactionMessageFeePayer(operator, m),
    (m) => K.setTransactionMessageLifetimeUsingBlockhash(bh, m),
    (m) => K.appendTransactionMessageInstruction(budget(200000), m),
  );
  const probe = K.compileTransaction(message);
  const { value: fee } = await rpc
    .getFeeForMessage(
      base64.encode(new Uint8Array(probe.messageBytes)) as K.TransactionMessageBytesBase64,
      { commitment: "confirmed" },
    )
    .send();
  if (fee === null) throw Error("Fee estimate expired. Refresh the plan.");
  const total = base + fee * BigInt(remain + count);
  const upFront =
    stage <= chunks + 1 ? (stage === 0 ? b : 0n) + p + d + fee * BigInt(chunks + 2 - stage) : 0n;
  return { rents, fee, total, required: total > upFront ? total : upFront };
}
export type Costs = Awaited<ReturnType<typeof estimate>>;
export async function buildStep(
  rpc: LaunchRPC,
  w: K.TransactionSigner,
  status: Activation,
  costs: Costs,
) {
  if (w.address !== operator || status.ready)
    throw Error("Only the Lamoo operator can install a pending release.");
  const { stage } = status;
  const [b, p, , r] = costs.rents;
  const bank = authority(w);
  if (stage === 0)
    return [
      ...allocate(w, "buffer", 37 + image.bytes, b!, status.buf),
      call([rw(buffer), ro(operator)], encode(0)),
    ];
  if (stage <= chunks) {
    const offset = (stage - 1) * stride,
      bytes = elf.slice(offset, offset + stride);
    return [
      call([rw(buffer), bank], Uint8Array.from([...encode(1, offset, bytes.length, 0), ...bytes])),
    ];
  }
  if (stage === chunks + 1)
    return [
      budget(1000000),
      ...allocate(w, "program", 36, p!, status.app),
      call(
        [
          bank,
          rw(asKey(plan.programData)),
          rw(program),
          rw(buffer),
          ro("SysvarRent111111111111111111111111111111111"),
          ro("SysvarC1ock11111111111111111111111111111111"),
          ro(sys),
          bank,
        ],
        encode(2, image.bytes, 0),
      ),
    ];
  const which = stage - (chunks + 2),
    config = await K.generateKeyPairSigner();
  const { fee, supply, permanent: lock, threshold } = plan.profiles[which]!;
  const target = threshold / 1e9;
  const params = M.buildCurve({
    token: {
      tokenType: M.TokenType.SPLToken,
      tokenBaseDecimal: 6,
      tokenQuoteDecimal: 9,
      tokenAuthorityOption: M.TokenAuthorityOption.Immutable,
      totalTokenSupply: supply,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: M.BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: {
          startingFeeBps: fee,
          endingFeeBps: fee,
          numberOfPeriod: 0,
          totalDuration: 0,
        },
      },
      dynamicFeeEnabled: false,
      collectFeeMode: M.CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: 100,
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: 1,
      migrationFeeOption: 6,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: { collectFeeMode: 0, dynamicFee: 0, poolFeeBps: fee },
    },
    liquidityDistribution: {
      partnerLiquidityPercentage: 0,
      partnerPermanentLockedLiquidityPercentage: 0,
      creatorLiquidityPercentage: which === 1 ? 0 : 100 - lock,
      creatorPermanentLockedLiquidityPercentage: lock,
      ...(which === 1
        ? {
            creatorLiquidityVestingInfoParams: {
              vestingPercentage: 25,
              bpsPerPeriod: 1000,
              cliffDurationFromMigrationTime: 2592000,
              numberOfPeriods: 10,
              totalDuration: 5184000,
            },
          }
        : {}),
    },
    lockedVesting: {
      totalLockedVestingAmount: 0,
      numberOfVestingPeriod: 0,
      cliffUnlockAmount: 0,
      totalVestingDuration: 0,
      cliffDurationFromMigrationTime: 0,
    },
    activationType: M.ActivationType.Timestamp,
    percentageSupplyOnMigration: 25,
    migrationQuoteThreshold: target,
  });
  const client = new M.DynamicBondingCurveClient(rpc);
  const create = await client.partner.createConfig2({
    payer: w,
    config,
    feeClaimer: operator,
    leftoverReceiver: operator,
    quoteMint: asKey(SOL),
    ...params,
  });
  const record: K.Instruction = {
    programAddress: program,
    accounts: [rw(book), bank, ro(config.address)],
    data: Uint8Array.of(5, which),
  };
  return [
    budget(450000),
    ...(which === 0 ? allocate(w, "registry", 128, r!, status.reg) : []),
    ...create.instructions,
    record,
  ];
}
