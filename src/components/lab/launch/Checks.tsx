import { useEffect, useState } from "react";
import {
  inspect,
  ruleNames,
  choices,
  display,
  short,
  sourceFor,
  travel,
  type Draft,
  type Passport,
} from "@/lib/lab/launch/policy";
import { crash } from "@/lib/lab/launch/stress";
import type { Config } from "@/lib/lab/launch/net";
import { explorer, type Registry, type Network } from "@/lib/lab/launch/chain";

export function FileLink({
  filename,
  data,
  label,
}: {
  filename: string;
  data: string;
  label: string;
}) {
  return (
    <a download={filename} href={"data:text/plain;charset=utf-8," + encodeURIComponent(data)}>
      {label} ↓
    </a>
  );
}
export function PublicKey({
  label,
  value,
  network,
}: {
  label: string;
  value: string;
  network: Network;
}) {
  return (
    <div className="lm-key">
      <span>{label}</span>
      <a href={explorer(network, value)} target="_blank" rel="noreferrer" title={value}>
        {value} ↗
      </a>
    </div>
  );
}
type Props = {
  registry: Registry;
  d: Draft;
  config: Config | undefined;
  source: string;
  change?: (limits: Draft["limits"]) => void;
  passport?: Passport | undefined;
};
export function Checks({ d, config, source, change, passport, registry }: Props) {
  const { network, deployment, certificate } = registry;
  const { config: p, mask, actual, bounds, slot } = inspect(d, registry);
  const [days, setDays] = useState(30);
  const [result, setResult] = useState<ReturnType<typeof crash>>();
  const [error, setError] = useState("");
  const lock = travel(d.profile, days * 86400);
  useEffect(() => {
    setResult(undefined);
    setError("");
  }, [d.profile, config]);
  const run = () => {
    if (config)
      try {
        setError("");
        setResult(crash(config, d.profile, days, registry));
      } catch (e) {
        setError(String(e));
      }
  };
  return (
    <div className="lm-checks">
      <section className="lm-panel">
        <div className="lm-kicker">01 / Proof before launch</div>
        <div className="lm-between">
          <h2>Check the promises</h2>
          <b className={mask ? "lm-red" : "lm-green"}>
            {mask ? "Blocked" : config ? "Pass" : "Checking"}
          </b>
        </div>
        <p>
          {change
            ? "Choose what you’re promising. A stricter limit than the curve can honour blocks launch."
            : "These promises were sealed at opening. Changing terms requires a fresh passport."}
        </p>
        <div className="lm-row lm-kicker">
          <span>Rule</span>
          <span>Promised</span>
          <span>Actual</span>
        </div>
        {ruleNames.map((rule, i) => (
          <div className={"lm-row " + (mask & (1 << i) ? "lm-breach" : "")} key={rule}>
            <span>{rule}</span>
            {change ? (
              <select
                aria-label={rule}
                value={d.limits[i]}
                onChange={(e) => {
                  const l: Draft["limits"] = [...d.limits];
                  l[i] = Number(e.target.value);
                  change(l);
                }}
              >
                {choices[i]!.map((c, v) => (
                  <option key={c} value={v}>
                    {display(c, i)}
                  </option>
                ))}
              </select>
            ) : (
              <span>{display(bounds[i]!, i)}</span>
            )}
            <strong>
              {display(actual[i]!, i)} {mask & (1 << i) ? "×" : "✓"}
            </strong>
          </div>
        ))}
        <p className="lm-note">
          Base fee applies on both sides of migration. The hold covers liquidity principal after
          graduation. Trading fees can still be collected.
        </p>
        <details>
          <summary>
            Lean 4 evidence · case {slot + 1} of {certificate.table.length}
          </summary>
          <p>
            Lean proved the four rules for the policy model. The Solana program enforces its
            decision table. Proofs cover these terms only. They cannot guarantee price, buyer
            behaviour or the entire Meteora program.
          </p>
          <p className="lm-code">Policy / {certificate.root}</p>
          <p className="lm-code">Guard / {deployment.hash}</p>
          <div className="lm-actions">
            {source && (
              <FileLink
                filename={(passport?.id || "Lamoo") + ".lean"}
                label="Replay this proof"
                data={sourceFor(d, source, registry)}
              />
            )}
            <a href={explorer(network, p.address)} target="_blank" rel="noreferrer">
              Curve {short(p.address)} ↗
            </a>
            <a href={explorer(network, deployment.program)} target="_blank" rel="noreferrer">
              Program ↗
            </a>
          </div>
          <p className="lm-note">
            Run the downloaded file with Lean 4.36.0. A zero in thisDecision means the terms pass.
          </p>
        </details>
      </section>
      <section className="lm-panel">
        <div className="lm-kicker">03 / Rug Time Machine</div>
        <h2>Who can take what?</h2>
        <p>
          Move forward from migration. Percentages refer to the original liquidity position, rounded
          to whole units on chain.
        </p>
        <div className="lm-actions">
          {[
            [1, "24 hours"],
            [30, "30 days"],
            [365, "12 months"],
          ].map(([n, label]) => (
            <button key={n} aria-pressed={days === n} onClick={() => setDays(Number(n))}>
              {label}
            </button>
          ))}
        </div>
        <label className="lm-between" htmlFor="lp-hold">
          Day {days}
          <b>{lock.free}% withdrawable</b>
        </label>
        <input
          id="lp-hold"
          type="range"
          min="0"
          max="365"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        />
        <div className="lm-bar" aria-hidden="true">
          <i style={{ width: lock.permanent + "%" }} />
          <i style={{ width: lock.vesting + "%" }} />
          <i style={{ width: lock.free + "%" }} />
        </div>
        <div className="lm-scale">
          <span>
            Permanent <b>{lock.permanent}%</b>
          </span>
          <span>
            Vesting <b>{lock.vesting}%</b>
          </span>
          <span>
            Unlocked <b>{lock.free}%</b>
          </span>
        </div>
        <p>
          {p.periods
            ? "A 30-day cliff precedes ten six-day periods. The first 2.5% becomes available on day 36."
            : p.permanent === 100
              ? "The creator has no scheduled route to withdraw the original liquidity."
              : "Half the initial position is transferable at migration."}{" "}
          The token cap stays at {p.supply.toLocaleString("en")}. No mint or freeze authority
          remains after launch.
        </p>
        <p className="lm-note">
          The position holder can collect fees and withdraw unlocked liquidity. This schedule
          excludes subsequent deposits, sales and changes of ownership.
        </p>
      </section>
      <section className="lm-panel lm-console">
        <div className="lm-kicker">04 / AI Crash Tests</div>
        <h2>Break the sequence.</h2>
        <p>
          Two search agents try mass selling and failed migration. They use Meteora’s curve maths
          and the selected on-chain configuration. No wallet or trades required.
        </p>
        <button className="lm-primary" disabled={!config} onClick={run}>
          {result ? "Run again" : "Run 512 simulations"} ↗
        </button>
        {error && <p role="alert">{error}</p>}
        {result && (
          <div aria-live="polite">
            <div className="lm-reading">
              <strong>{result.drawdown.loss}%</strong>
              <span>Largest simulated price drop found</span>
            </div>
            <p className="lm-code">{result.drawdown.path.join(" / ")}</p>
            <h3>What if migration stalls?</h3>
            <p>
              {result.outage.blocked} of 6 orders blocked in the worst exit sequence. A full curve
              closes while the new pool is unavailable.
            </p>
            <p className="lm-code">{result.outage.path.join(" / ")}</p>
            <h3>Same orders, different queue</h3>
            <p className="lm-code">A / {result.ahead.path.join(" / ")}</p>
            <p className="lm-code">B / {result.behind.path.join(" / ")}</p>
            <p>
              At day {days}, a full withdrawal of all unlocked liquidity would leave{" "}
              {100 - lock.free}% of the original position.
            </p>
            <details>
              <summary>Method & assumptions</summary>
              <p>
                Two deterministic upper confidence bound searches explore 256 six-order paths each
                from curve opening. Buys use 10%, 45% or 110% of the graduation target, with partial
                fills. Sells use half or all acquired units. Drawdown uses the squared price ratio.
                This tests scenarios, not their likelihood.
              </p>
            </details>
          </div>
        )}
      </section>
    </div>
  );
}
