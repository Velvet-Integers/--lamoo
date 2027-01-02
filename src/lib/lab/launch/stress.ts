import {
  calculateBaseToQuoteFromAmountIn,
  calculateQuoteToBaseFromAmountIn,
  getFeeOnAmount,
} from "@meteora-ag/dynamic-bonding-curve-sdk/math";
import type { Config } from "./net";
import { development, type Registry } from "./chain";
import { travel } from "./policy";

type State = {
  sqrt: bigint;
  reserve: bigint;
  inventory: bigint;
  peak: bigint;
  loss: number;
  blocked: number;
  path: string[];
};
const actions = ["buy 10%", "buy 45%", "buy to target", "sell half", "sell all"];
// Orders are relative to the published graduation target and the simulated trader's own inventory.
// At graduation the DBC closes even if the migration transaction fails to land.
export function move(c: Config, s: State, a: number): State {
  const path = [...s.path, actions[a]!];
  const blocked = () => ({
    ...s,
    blocked: s.blocked + 1,
    path: [...s.path, actions[a] + " (closed)"],
  });
  if (s.sqrt >= c.migrationSqrtPrice || s.reserve >= c.migrationQuoteThreshold) return blocked();
  const fee = (amount: bigint) =>
    getFeeOnAmount(c.poolFees.baseFee.cliffFeeNumerator, amount, false).amount;
  const buy = a < 3;
  const input = buy
    ? fee((c.migrationQuoteThreshold * [10n, 45n, 110n][a]!) / 100n)
    : s.inventory / (a === 3 ? 2n : 1n);
  if (!input) return { ...s, path: [...s.path, "no inventory"] };
  const q = buy
    ? calculateQuoteToBaseFromAmountIn(c, s.sqrt, input, c.migrationSqrtPrice)
    : calculateBaseToQuoteFromAmountIn(c, s.sqrt, input);
  const used = input - q.amountLeft;
  if (used <= 0n || q.outputAmount <= 0n) return blocked();
  const reserve = s.reserve + (buy ? used : -q.outputAmount);
  const inventory = s.inventory + (buy ? q.outputAmount : -used);
  if (inventory < 0n || reserve < 0n) throw Error("Inconsistent reserve or token balance");
  const sqrt = q.nextSqrtPrice,
    peak = sqrt > s.peak ? sqrt : s.peak;
  const loss = Math.max(
    s.loss,
    Number(((peak * peak - sqrt * sqrt) * 10000n) / (peak * peak)) / 100,
  );
  path[path.length - 1] +=
    " → " +
    (buy
      ? (Number(q.outputAmount) / 1e6).toLocaleString("en", { maximumFractionDigits: 2 }) +
        " tokens"
      : (Number(fee(q.outputAmount)) / 1e9).toFixed(7) + " SOL");
  return { sqrt, reserve, inventory, peak, loss, blocked: s.blocked, path };
}

type Node = { s: State; visits: number; reward: number; kids: Node[] };
function node(s: State): Node {
  return { s, visits: 0, reward: 0, kids: [] };
}
export function crash(c: Config, index: number, days: number, registry: Registry = development) {
  const { profiles } = registry;
  if (
    c.migrationQuoteThreshold !== BigInt(profiles[index]!.threshold) ||
    c.poolFees.dynamicFee.initialized
  )
    throw Error("Expected this profile’s fixed curve");
  const start: State = {
    sqrt: c.sqrtStartPrice,
    peak: c.sqrtStartPrice,
    reserve: 0n,
    inventory: 0n,
    loss: 0,
    blocked: 0,
    path: [],
  };
  // Upper confidence bound tree search. Alternate the reward between a peak-to-trough
  // move and unavailable exits. No randomness, language model or network transactions.
  const search = (exit: boolean) => {
    const root = node(start);
    let worst = start,
      score = -1;
    for (let i = 0; i < 256; i++) {
      let at = root;
      const seen = [at];
      for (let j = 0; j < 6; j++) {
        const allowed = at.s.inventory ? [0, 1, 2, 3, 4] : [0, 1, 2];
        const ucb = (n: Node) =>
          n.reward / n.visits + Math.sqrt((2 * Math.log(at.visits)) / n.visits);
        if (at.kids.length < allowed.length) {
          const child = node(move(c, at.s, allowed[at.kids.length]!));
          at.kids.push(child);
          at = child;
        } else at = at.kids.reduce((x, y) => (ucb(x) >= ucb(y) ? x : y));
        seen.push(at);
      }
      const value = exit
        ? at.s.path.filter((p) => p.startsWith("sell") && p.endsWith("(closed)")).length / 6
        : at.s.loss / 100;
      for (const n of seen) {
        n.reward += value;
        n.visits++;
      }
      if (value > score) {
        worst = at.s;
        score = value;
      }
    }
    return worst;
  };
  const first = move(c, start, 1),
    ahead = move(c, move(c, first, 4), 2),
    behind = move(c, move(c, first, 2), 4);
  const access = travel(index, days * 86400);
  return {
    drawdown: search(false),
    outage: search(true),
    ahead,
    behind,
    retained: 100 - access.free,
    runs: 512,
  };
}
