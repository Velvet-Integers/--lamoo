import { plan, explorer } from "@/lib/lab/launch/chain";
import { steps, type Costs, type Activation } from "@/lib/lab/launch/install";
import { amount, names, short } from "@/lib/lab/launch/policy";
import { FRAMES } from "@/lib/lab/gallery";

export function MainnetSetup({
  status,
  costs,
  busy,
  account,
  review,
  reload,
}: {
  status: Activation | undefined;
  costs: Costs | undefined;
  busy: boolean;
  account: string | undefined;
  review: () => void;
  reload: () => void;
}) {
  const owner = account === plan.owner;
  const step = status?.stage ?? 0;
  const required = costs?.required ?? 0n;
  const shortfall = required - (status?.balance ?? 0n);
  return (
    <div className="lm-install">
      <section className="lm-panel lm-flight">
        <div className="lm-between">
          <span className="lm-kicker">Mainnet deployment</span>
          <span className="lm-kicker">
            {status ? step + " / " + steps + " finalised" : "Awaiting verification"}
          </span>
        </div>
        <h2>{status ? status.title : "Checking Solana…"}</h2>
        <progress value={step} max={steps} />
        <p>
          Public launches stay closed until the guard and all three curve accounts match the
          published policy.
        </p>
        <div className="lm-stages">
          {["Upload guard", "Deploy program", "Vault", "Vesting", "Liquid"].map((s, i) => (
            <div key={s}>
              <span>{s}</span>
              <b>
                {step >= [steps - 4, steps - 3, steps - 2, steps - 1, steps][i]!
                  ? "Verified"
                  : i >= 2
                    ? amount(plan.profiles[i - 2]!.threshold) + " SOL"
                    : "Pending"}
              </b>
            </div>
          ))}
        </div>
        <div className="lm-actions">
          <a href="/launch">Use devnet ↗</a>
          <button disabled={busy} onClick={reload}>
            Refresh checks
          </button>
        </div>
      </section>
      <section className="lm-panel lm-funds">
        <div className="lm-kicker">Operator console / real SOL</div>
        <h2>Deployment budget</h2>
        <p>
          Only the operator can create these accounts. Each step requires a separate wallet
          signature.
        </p>
        <a
          href={explorer("mainnet", plan.owner)}
          className="lm-code"
          target="_blank"
          rel="noreferrer"
        >
          Operator · {short(plan.owner)} ↗
        </a>
        <div className="lm-stages">
          <div>
            <span>Wallet balance</span>
            <b>{status ? amount(status.balance) + " SOL" : "Checking"}</b>
          </div>
          <div>
            <span>Remaining net cost</span>
            <b>{costs ? amount(costs.total) + " SOL" : "Checking"}</b>
          </div>
          <div>
            <span>Upfront balance needed</span>
            <b>{costs ? amount(required) + " SOL" : "Checking"}</b>
          </div>
        </div>
        <p className="lm-note">
          Rent and network fees are estimates. The upload buffer is reclaimed during deployment.
          Each review shows the simulated change to your wallet.
        </p>
        {costs && shortfall > 0n && (
          <p className="lm-code">Funding gap · {amount(shortfall)} SOL</p>
        )}
        {owner ? (
          <button
            className="lm-primary"
            onClick={review}
            disabled={!status || !costs || shortfall > 0n || busy}
          >
            Review step {step + 1} ↗
          </button>
        ) : (
          <p className="lm-note">
            {account
              ? "The connected address is not the deployment operator."
              : "Connect the operator wallet above to continue."}
          </p>
        )}
        <details>
          <summary>Check release addresses</summary>
          {Object.entries({
            Operator: plan.owner,
            Program: plan.program,
            Buffer: plan.buffer,
            Directory: plan.registry,
          }).map(([n, v]) => (
            <p className="lm-code" key={n}>
              {n} /{" "}
              <a target="_blank" rel="noreferrer" href={explorer("mainnet", v)}>
                {v}
              </a>
            </p>
          ))}
          {status && <p className="lm-code">Guard SHA-256 / {status.registry.deployment.hash}</p>}
        </details>
      </section>
      <section className="lm-panel lm-spec">
        <img src={FRAMES.find((f) => f.id === "the-test")!.src} alt="" width="146" height="121" />
        <div>
          <div className="lm-kicker">Meteora DBC → DAMM v2</div>
          <h2>Graduation targets</h2>
          <p>
            These targets are amounts traded into each curve. They are separate from the deployment
            budget.
          </p>
        </div>
        <div className="lm-targets">
          {plan.profiles.map((p, i) => (
            <div key={p.hash}>
              <b>{names[i]}</b>
              <strong>{amount(p.threshold)} SOL</strong>
              <span>
                {p.permanent}% permanently locked · {p.fee / 100}% base fee
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
