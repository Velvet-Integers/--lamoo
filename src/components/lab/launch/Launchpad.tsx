import { FRAMES } from "@/lib/lab/gallery";
import { useEffect, useMemo, useRef, useState } from "react";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";
import { getWallets } from "@wallet-standard/app";
import {
  counterexample,
  defaultLimits,
  digest,
  display,
  inspect,
  launchSchema,
  names,
  ruleNames,
  short,
  sourceFor,
  states,
  units,
  amount,
  metadataURI,
  type Draft,
  type Passport,
} from "@/lib/lab/launch/policy";
import {
  development,
  production,
  networks,
  explorer,
  passportUrl,
  requestedNetwork,
  plan,
  type Network,
} from "@/lib/lab/launch/chain";
import { activation, estimate, type Costs, type Activation } from "@/lib/lab/launch/install";
import { makeRpc, marketApi, readRetry, type Config, type MarketApi } from "@/lib/lab/launch/net";
import { MainnetSetup } from "./Activation";
import {
  connect,
  prepareInstall,
  pendingReceipt,
  resolveReceipt,
  clearReceipt,
  type Pending,
  options,
  prepare,
  submit,
  type Session,
  type Review,
} from "@/lib/lab/launch/wallet";
import { Checks, PublicKey, FileLink } from "./Checks";
import "./launch.css";

type ResponseData = Awaited<ReturnType<MarketApi["evidence"]>>;
type Plan = {
  instructions: readonly Instruction[];
  title: string;
  description: string;
  id: string;
};
const initial: Draft = {
  name: "",
  symbol: "",
  profile: 0,
  limits: defaultLimits(0),
  seconds: 60,
  bounty: 5000000,
};
const msg = (e: unknown) =>
  e instanceof Error ? e.message.slice(0, 330) : "Unable to complete the request";

const serial = (x: unknown) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
const time = (s: number) => new Date(s * 1000).toUTCString();

export function Launchpad() {
  const [network, setNetwork] = useState<Network | "invalid">();
  useEffect(() => {
    const change = () => {
      try {
        setNetwork(requestedNetwork(location.search));
      } catch {
        setNetwork("invalid");
      }
    };
    change();
    addEventListener("popstate", change);
    return () => removeEventListener("popstate", change);
  }, []);
  if (!network)
    return (
      <main className="lm">
        <p>Checking Solana network…</p>
      </main>
    );
  if (network === "invalid")
    return (
      <main className="lm">
        <h2>Unknown network</h2>
        <a href="/launch">Open devnet</a> · <a href="/launch?network=mainnet">Open mainnet</a>
      </main>
    );
  return <LaunchSession key={network} network={network} />;
}
function LaunchSession({ network }: { network: Network }) {
  const live = network === "mainnet",
    chain = networks[network];
  const [state, setState] = useState<Activation>(),
    [costs, setCosts] = useState<Costs>(),
    [issue, setIssue] = useState("");
  const [pending, setPending] = useState<Pending | undefined>(() => pendingReceipt(network));
  const [ack, setAck] = useState(false);
  const available = !live || !!state?.ready;
  const registry = live ? (state?.registry ?? production) : development;
  const { profiles, certificate, deployment } = registry;
  const rpc = useMemo(() => makeRpc(network), [network]);
  const api = useMemo(() => marketApi(registry, rpc), [registry, rpc]);
  const {
    claim,
    evidence,
    launch,
    listRecords,
    loadRecord,
    migrate,
    propose,
    retire,
    trade,
    verified,
  } = api;
  const url = (id: string) => passportUrl(network, id);
  const explore = (id: string, kind: "address" | "tx" = "address") => explorer(network, id, kind);
  const [revision, bump] = useState(0);
  const reload = () => {
    bump((v) => v + 1);
    refresh((v) => v + 1);
  };
  useEffect(() => {
    if (!live) return;
    let current = true;
    setIssue("");
    setCosts(undefined);
    readRetry(() => activation(rpc))
      .then(async (status) => {
        if (!current) return;
        setState(status);
        if (!status.ready) {
          const next = await readRetry(() => estimate(rpc, status));
          if (current) setCosts(next);
        }
      })
      .catch((e) => {
        if (current) {
          setState(undefined);
          setIssue(msg(e));
        }
      });
    return () => {
      current = false;
    };
  }, [live, revision, rpc]);

  const [id, setId] = useState(""),
    [lookup, setLookup] = useState("");
  const [draft, setDraft] = useState<Draft>(initial),
    [bond, setBond] = useState("0.005");
  const [p, setPass] = useState<Passport>(),
    [data, setData] = useState<ResponseData>();
  const [config, setConfig] = useState<Config>(),
    [source, setSource] = useState("");
  const [version, refresh] = useState(0),
    [records, setRecords] = useState<Passport[]>([]);
  const [problem, setProblem] = useState(""),
    [directoryError, setDirectoryError] = useState(""),
    [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session>(),
    [wallets, setWallets] = useState<ReturnType<typeof options>>([]);
  const [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [receipt, setReceipt] = useState(""),
    [error, setError] = useState("");
  const [review, setReview] = useState<Review & Omit<Plan, "instructions">>();
  const [now, setNow] = useState(0),
    [sold, setSold] = useState(false),
    [size, setSize] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const creator = session?.actor.address === p?.owner && !!session;
  useEffect(() => {
    const change = () => {
      setId(new URLSearchParams(location.search).get("passport") || "");
      setReview(undefined);
    };
    const sync = () => setWallets(options(network));
    const off = getWallets().on("register", sync),
      off2 = getWallets().on("unregister", sync);
    change();
    sync();
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    addEventListener("popstate", change);
    return () => {
      clearInterval(tick);
      off();
      off2();
      removeEventListener("popstate", change);
    };
  }, [network]);
  useEffect(() => {
    if (!available) return;
    let current = true;
    setDirectoryError("");
    readRetry(listRecords)
      .then((v) => {
        if (current) setRecords(v);
      })
      .catch((e) => {
        if (current) setDirectoryError(msg(e));
      })
      .finally(() => {
        if (current) setLoaded(true);
      });
    return () => {
      current = false;
    };
  }, [version, available, listRecords]);
  useEffect(() => {
    if (!available) return;
    let live = true;
    setProblem("");
    setPass(undefined);
    setData(undefined);
    setConfig(undefined);
    setSource("");
    async function check() {
      const [record, src] = await Promise.all([
        id ? readRetry(() => loadRecord(id)) : undefined,
        fetch("/launch/Policy.lean").then((r) => r.text()),
      ]);
      if (!live) return;
      if (digest(src) !== certificate.src) throw Error("Could not authenticate Lean source");
      if (record) {
        const next = await readRetry(() => evidence(record));
        if (live) {
          setData(next);
          setPass(record);
          setConfig(next.config);
        }
      } else {
        const next = await readRetry(() => verified(draft.profile));
        if (live) setConfig(next);
      }
      if (live) setSource(src);
    }
    void check().catch((e) => {
      if (live) setProblem(msg(e));
    });
    return () => {
      live = false;
    };
  }, [id, version, draft.profile, available, certificate.src, evidence, loadRecord, verified]);
  useEffect(() => {
    setAck(false);
    if (review) modal.current?.showModal();
    else modal.current?.close();
  }, [review]);
  function go(key: string, keep = false) {
    if (!keep) {
      setError("");
      setNotice("");
      setReceipt("");
    }
    setLookup("");
    setSize("");
    setSold(false);
    setId(key);
    setPass(undefined);
    setData(undefined);
    setConfig(undefined);
    refresh((v) => v + 1);
    window.history.pushState(window.history.state, "", url(key));
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const d = p ?? draft,
    profile = profiles[d.profile]!,
    decision = inspect(d, registry);
  const remaining = p ? Math.max(0, p.until - Math.floor(now / 1000)) : 0;
  const ready = available && !!config && !!source && !problem && !busy && !pending;
  const market = data?.market,
    damm = data?.damm;
  const fill = market
    ? Math.min(100, (Number(market.v.poolState.quoteReserve) * 100) / profile.threshold)
    : 0;
  const lock = useRef(false);
  async function task(text: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(text);
    setNotice("");
    setError("");
    setReceipt("");
    try {
      await fn();
    } catch (e) {
      setError(msg(e));
    } finally {
      lock.current = false;
      setPending(pendingReceipt(network));
      setBusy("");
    }
  }
  async function reviewPlan(make: (w: Session["actor"]) => Promise<Plan>) {
    await task("Simulating on " + network + "…", async () => {
      if (!session) {
        window.scrollTo({ top: 0, behavior: "instant" });
        throw Error(
          "Connect a Solana wallet with " +
            network +
            " and transaction signing enabled. You can inspect and simulate without one.",
        );
      }
      if (!ready) throw Error("Wait for profile verification.");
      sourceFor(d, source, registry);
      const { instructions, ...info } = await make(session.actor);
      const tx = await prepare(api, session.actor, d.profile, instructions);
      setReview({ ...info, ...tx });
    });
  }
  async function sign() {
    if (!review || !session || (live && !ack)) return;
    const current = review;
    setReview(undefined);
    await task("Waiting for your wallet and " + network + " confirmation…", async () => {
      await submit(current, session, setReceipt, current.id, current.title);
      setNotice("Confirmed on " + network + ". " + current.title + ".");
      if (available) go(current.id, true);
      else reload();
    });
  }
  function reviewDeployment() {
    void task("Simulating the next deployment step…", async () => {
      if (!session || !state || state.ready || pending)
        throw Error("Refresh the deployment state and connect the operator wallet.");
      const result = await prepareInstall(rpc, session, state.stage);
      setReview({
        ...result,
        id: plan.program,
        title: state.title,
        description:
          "Step " +
          (state.stage + 1) +
          ". The operator funds deployment and controls guard upgrades. This transaction does not mint tokens.",
      });
    });
  }
  function recover(r: Pending) {
    void task("Checking the original signature…", async () => {
      const result = await resolveReceipt(rpc, r);
      setReceipt(r.signature);
      if (result === "pending") {
        setNotice("Still awaiting finalisation. Do not resubmit.");
        return;
      }
      clearReceipt(network, r.signature);
      setNotice(
        result === "finalized"
          ? "Finalised. " + r.action + "."
          : result === "expired"
            ? "Blockhash expired. Verify the account and transaction before creating a fresh review."
            : "Transaction failed. Check the logs before a new review.",
      );
      if (result === "finalized" && r.record !== plan.program) go(r.record, true);
      else reload();
    });
  }
  function open() {
    void reviewPlan(async (w) => {
      const result = launchSchema.safeParse({ ...draft, bounty: Number(units(bond, 9)) });
      if (!result.success)
        throw Error(
          "Use a 1–32 character English name, a 1–10 character ticker (A–Z, 0–9) and a bounty from 0.001 to 1 " +
            network +
            " SOL.",
        );
      const next = await generateKeyPairSigner();
      return {
        title: decision.mask ? "Fund a blocked proposal" : "Open public review",
        id: next.address,
        instructions: await propose(result.data, w, next),
        description:
          result.data.name +
          " / " +
          draft.symbol +
          " · " +
          names[draft.profile] +
          " · " +
          draft.seconds +
          " seconds · " +
          bond +
          " SOL bounty + 0.003 SOL permanent record reserve. " +
          decision.bounds.map((v, i) => ruleNames[i] + " " + display(v, i)).join(" · ") +
          ". " +
          (decision.mask
            ? "This proposal cannot launch. Another wallet can take the bounty now."
            : "The bounty returns on launch or retirement after review."),
      };
    });
  }
  return (
    <main className="lm">
      <div className="lm-head">
        <div>
          <div className="lm-kicker">
            ??? &nbsp; / &nbsp; Solana {network} &nbsp; + &nbsp; Meteora
          </div>
          <h1>
            Lean 4 launchpad<span>.</span>
          </h1>
          <p>Write the rules. Put a bounty on them. Let anyone check.</p>
        </div>
        <img
          src={FRAMES.find((frame) => frame.id === "the-test")!.src}
          width="176"
          height="112"
          alt="Lamoo cow at the test bench"
        />
      </div>
      <nav className="lm-networks" aria-label="Solana network">
        <a href="/launch" aria-current={!live ? "page" : undefined}>
          Devnet
        </a>
        <a data-real="true" href="/launch?network=mainnet" aria-current={live ? "page" : undefined}>
          Mainnet
        </a>
        <span className="lm-kicker">
          {live
            ? available
              ? "Verified · real SOL"
              : state
                ? "Deployment pending"
                : "Checking mainnet"
            : "Test SOL only"}
        </span>
      </nav>
      <div className="lm-toolbar">
        <div className="lm-actions">
          {available && (
            <>
              <button aria-pressed={!id} disabled={!!busy} onClick={() => go("")}>
                New launch
              </button>
              <a href="#passports">Passports ↓</a>
            </>
          )}
          <button disabled={!!busy} onClick={reload}>
            Refresh ↻
          </button>
        </div>
        <div className="lm-actions">
          {session ? (
            <button onClick={() => setSession(undefined)} disabled={!!busy}>
              {session.name} · {short(session.actor.address)} ×
            </button>
          ) : wallets.length ? (
            wallets.map((w, i) => (
              <button
                key={i}
                className="lm-primary"
                disabled={!!busy}
                onClick={() =>
                  task("Connecting to " + w.name + "…", async () => {
                    setSession(await connect(w, network));
                  })
                }
              >
                Connect {w.name}
              </button>
            ))
          ) : (
            <button
              onClick={() => {
                setWallets(options(network));
                setNotice(
                  "Use a Solana Wallet Standard extension with " +
                    network +
                    " and transaction signing enabled. Unlock it and refresh this page. You can check any passport without a wallet.",
                );
              }}
            >
              {chain.label} wallet help
            </button>
          )}
        </div>
      </div>
      <div className="lm-kicker lm-warning">
        {live
          ? "Real SOL · Check the amount and program before signing. The guard is upgradeable."
          : "Test tokens only · Never send real SOL · Wallet signatures are separate from account sign-in"}
      </div>
      {pending && (
        <div className="lm-panel">
          <div className="lm-kicker">Pending / {pending.action}</div>
          <p>A previous transaction needs confirmation. Check its signature before trying again.</p>
          <div className="lm-actions">
            <a target="_blank" rel="noreferrer" href={explore(pending.signature, "tx")}>
              {short(pending.signature)} ↗
            </a>
            <button disabled={!!busy} onClick={() => recover(pending)}>
              Check signature
            </button>
          </div>
        </div>
      )}
      {(busy || notice || error || receipt || problem || issue) && (
        <div className="lm-alert" role="status">
          <span>{busy || error || notice || issue || problem}</span>
          {problem && <button onClick={reload}>Retry checks</button>}
          {receipt && (
            <a href={explore(receipt, "tx")} target="_blank" rel="noreferrer">
              Transaction {short(receipt)} ↗
            </a>
          )}
        </div>
      )}
      {!available ? (
        <MainnetSetup
          account={session?.actor.address}
          status={state}
          costs={costs}
          busy={!!busy || !!pending}
          review={reviewDeployment}
          reload={reload}
        />
      ) : (
        <>
          {id && !p ? (
            <section className="lm-panel">
              <h2>{problem ? "Unable to verify passport" : "Checking passport…"}</h2>
              <p className="lm-code">{id}</p>
              {problem && <p>{problem}</p>}
            </section>
          ) : (
            <div className="lm-layout">
              <div className="lm-editor">
                {!p ? (
                  <section className="lm-panel">
                    <div className="lm-kicker">Token setup / SPL</div>
                    <h2>Choose a curve</h2>
                    <div className="lm-pair">
                      <label>
                        Token name
                        <input
                          maxLength={32}
                          placeholder="Name"
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        />
                      </label>
                      <label>
                        Ticker
                        <input
                          value={draft.symbol}
                          maxLength={10}
                          placeholder="SYMBOL"
                          onChange={(e) =>
                            setDraft({ ...draft, symbol: e.target.value.toUpperCase() })
                          }
                        />
                      </label>
                    </div>
                    <div className="lm-options">
                      {profiles.map((c, i) => (
                        <button
                          key={c.address}
                          aria-pressed={draft.profile === i}
                          onClick={() => {
                            if (draft.profile !== i) {
                              setConfig(undefined);
                              setDraft({ ...draft, profile: i, limits: defaultLimits(i) });
                            }
                          }}
                        >
                          <span>
                            <strong>{names[i]}</strong> ·{" "}
                            {c.supply === 1e9 ? "1B" : c.supply / 1e6 + "M"} tokens · {c.fee / 100}%
                            fee
                          </span>
                          <small>
                            {c.permanent}% permanent LP · {amount(c.threshold)} SOL target
                          </small>
                        </button>
                      ))}
                    </div>
                    <p>
                      Each curve uses six decimals and graduates into DAMM v2. The creator receives
                      the creator share of trading fees. Protocol fees still apply.
                    </p>
                  </section>
                ) : (
                  <section className="lm-panel">
                    <div className="lm-kicker">05 / Token Passport</div>
                    <div className="lm-between">
                      <h2>{p.name}</h2>
                      <b className={p.mask ? "lm-red" : "lm-green"}>
                        {p.mask && p.phase === 1 ? "Challengeable" : states[p.phase]}
                      </b>
                    </div>
                    <p>
                      {p.symbol} · {names[p.profile]} · {time(p.opened)}
                    </p>
                    <p className="lm-note">
                      The guard and curve match the published hashes. Recheck on refresh.
                    </p>
                    <PublicKey network={network} label="Passport" value={p.id} />
                    <PublicKey network={network} label="Creator" value={p.owner} />
                    <PublicKey network={network} label="Config" value={profile.address} />
                    {p.mint && <PublicKey network={network} label="Mint" value={p.mint} />}
                    {p.pool && <PublicKey network={network} label="DBC" value={p.pool} />}
                    {damm && (
                      <>
                        <PublicKey network={network} label="DAMM v2" value={damm.id} />
                        <p>
                          Pair and fee checked. Permanent liquidity is{" "}
                          {Number((damm.d.permanentLockLiquidity * 1000000n) / damm.d.liquidity) /
                            10000 <
                          0.01
                            ? "below 0.01"
                            : (
                                (Number(damm.d.permanentLockLiquidity) / Number(damm.d.liquidity)) *
                                100
                              ).toFixed(2)}
                          % of current liquidity.
                        </p>
                        <details>
                          <summary>Raw liquidity units</summary>
                          <p className="lm-code">
                            Locked {String(damm.d.permanentLockLiquidity)} / total{" "}
                            {String(damm.d.liquidity)}
                          </p>
                        </details>
                      </>
                    )}
                    {market && (
                      <p>
                        Supply{" "}
                        {(Number(market.supply) / 1e6).toLocaleString("en", {
                          maximumFractionDigits: 6,
                        })}{" "}
                        · Mint and freeze authority revoked.
                      </p>
                    )}
                    <div className="lm-actions">
                      <button
                        onClick={() =>
                          task("Copying…", async () => {
                            await navigator.clipboard.writeText(location.origin + url(p.id));
                            setNotice("Passport link copied.");
                          })
                        }
                      >
                        Copy link
                      </button>
                      <FileLink
                        label="Evidence"
                        filename={p.id + ".json"}
                        data={serial({
                          passport: p,
                          program: deployment,
                          profile,
                          certificate,
                          market,
                          damm,
                          network: chain.chain,
                          genesis: chain.genesis,
                          ...(live ? { plan } : {}),
                        })}
                      />
                      {p.mint && (
                        <a href={metadataURI(p.id, network)} target="_blank" rel="noreferrer">
                          Metadata ↗
                        </a>
                      )}
                    </div>
                  </section>
                )}
                <section className="lm-panel">
                  <div className="lm-kicker">02 / Get paid to stop a launch</div>
                  <h2>{p ? amount(p.bounty) + " SOL bounty" : "Fund the review"}</h2>
                  {!p ? (
                    <>
                      <div className="lm-pair">
                        <label>
                          Window
                          <select
                            value={draft.seconds}
                            onChange={(e) =>
                              setDraft({ ...draft, seconds: Number(e.target.value) })
                            }
                          >
                            {[60, 3600, 86400, 604800].map((s, i) => (
                              <option value={s} key={s}>
                                {["1 minute", "1 hour", "1 day", "7 days"][i]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {chain.label} SOL
                          <input
                            value={bond}
                            inputMode="decimal"
                            onChange={(e) => setBond(e.target.value)}
                          />
                        </label>
                      </div>
                      <p>
                        A different wallet can claim a broken promise. The first valid claim wins.
                        Passing terms return the bounty at launch or retirement after review. A
                        permanent record costs 0.003 SOL plus network fees.
                      </p>
                      {decision.mask !== 0 && (
                        <p className="lm-red">
                          These terms fail. Funding makes the bounty claimable immediately and
                          permanently blocks this proposal.
                        </p>
                      )}
                      <button disabled={!ready} className="lm-primary" onClick={open}>
                        {!config
                          ? "Checking " + network + "…"
                          : decision.mask
                            ? "Review blocked proposal"
                            : "Review & fund"}{" "}
                        ↗
                      </button>
                    </>
                  ) : p.phase === 2 ? (
                    <>
                      <p>
                        Paid for a breach of {ruleNames[p.claim!]}. This passport cannot launch.
                      </p>
                      <PublicKey network={network} label="Winner" value={p.winner!} />
                      <FileLink
                        label="Counterexample"
                        filename="counterexample.json"
                        data={serial(counterexample(p, p.claim!, registry))}
                      />
                    </>
                  ) : p.phase !== 1 ? (
                    <p>
                      Bounty returned when {p.phase === 3 ? "launched" : "retired"} on{" "}
                      {time(p.closed)}.
                    </p>
                  ) : p.mask ? (
                    <>
                      <p>
                        Launch blocked. A wallet other than the creator can submit one of the failed
                        rules.
                      </p>
                      {ruleNames.map((rule, i) =>
                        p.mask & (1 << i) ? (
                          <div className="lm-actions" key={rule}>
                            <FileLink
                              label={rule}
                              filename={"rule-" + i + ".json"}
                              data={serial(counterexample(p, i, registry))}
                            />
                            <button
                              disabled={!ready || creator}
                              onClick={() =>
                                reviewPlan(async (w) => ({
                                  title: "Claim bounty",
                                  description:
                                    rule +
                                    " failed. Claim " +
                                    amount(p.bounty) +
                                    " " +
                                    network +
                                    " SOL and stop the launch.",
                                  instructions: claim(p, w, i),
                                  id: p.id,
                                }))
                              }
                            >
                              Claim for rule {i + 1}
                            </button>
                          </div>
                        ) : null,
                      )}
                    </>
                  ) : (
                    <>
                      <p>
                        {remaining
                          ? "Review closes in " + remaining + " seconds."
                          : "Review complete."}{" "}
                        Only the creator can launch or retire this proposal.
                      </p>
                      <div className="lm-actions">
                        <button
                          className="lm-primary"
                          disabled={!creator || !ready || !!remaining}
                          onClick={() =>
                            reviewPlan(async (w) => {
                              const mint = await generateKeyPairSigner();
                              return {
                                id: p.id,
                                title: "Create token and pool",
                                description:
                                  p.name +
                                  " · " +
                                  p.symbol +
                                  " · " +
                                  names[p.profile] +
                                  " · mint " +
                                  mint.address +
                                  ". Pool creation, final checks and bounty refund are atomic.",
                                instructions: await launch(p, w, mint),
                              };
                            })
                          }
                        >
                          Launch on {network}
                        </button>
                        <button
                          disabled={!creator || !ready || !!remaining}
                          onClick={() =>
                            reviewPlan(async (w) => ({
                              title: "Retire proposal",
                              id: p.id,
                              description:
                                "Permanently close this passport and recover your bounty.",
                              instructions: retire(p, w),
                            }))
                          }
                        >
                          Retire
                        </button>
                      </div>
                    </>
                  )}
                </section>
                {p && market && config && (
                  <section className="lm-panel">
                    <div className="lm-kicker">Meteora / {network}</div>
                    <h2>{damm ? "Graduated" : "Bonding curve"}</h2>
                    <progress max="100" value={fill} />
                    <p>
                      {amount(market.v.poolState.quoteReserve)} / {amount(profile.threshold)} SOL ·{" "}
                      {fill.toFixed(2)}%
                    </p>
                    {damm ? (
                      <p>
                        Trading on the initial curve has closed.{" "}
                        <a href={explore(damm.id)} target="_blank" rel="noreferrer">
                          Inspect DAMM v2 ↗
                        </a>
                      </p>
                    ) : fill >= 100 ? (
                      <>
                        <p>
                          The target has been reached. Any {network} wallet can fund the migration.
                          Review the rent and fee estimate first.
                        </p>
                        <button
                          className="lm-primary"
                          disabled={!ready}
                          onClick={() =>
                            reviewPlan(async (w) => ({
                              title: "Migrate to DAMM v2",
                              id: p.id,
                              description:
                                "Pay for pool creation. The initial creator position follows the published liquidity rules.",
                              instructions: await migrate(market, config, w),
                            }))
                          }
                        >
                          Review migration
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="lm-pair">
                          <label>
                            Direction
                            <select
                              value={sold ? "sell" : "buy"}
                              onChange={(e) => {
                                setSize("");
                                setSold(e.target.value === "sell");
                              }}
                            >
                              <option value="buy">Buy</option>
                              <option value="sell">Sell</option>
                            </select>
                          </label>
                          <label>
                            {sold ? p.symbol : chain.label + " SOL"}
                            <input
                              value={size}
                              inputMode="decimal"
                              onChange={(e) => setSize(e.target.value)}
                            />
                          </label>
                        </div>
                        <p>
                          Partial fills allowed. Minimum output uses 0.5% slippage. The curve closes
                          at the target.
                        </p>
                        <button
                          className="lm-primary"
                          disabled={!ready}
                          onClick={() =>
                            reviewPlan(async (w) => {
                              const t = await trade(
                                market,
                                config,
                                w,
                                sold,
                                units(size, sold ? 6 : 9),
                              );
                              return {
                                id: p.id,
                                title: sold ? "Sell " + p.symbol : "Buy " + p.symbol,
                                instructions: t.instructions,
                                description:
                                  "Up to " +
                                  size +
                                  " " +
                                  (sold ? p.symbol : "SOL") +
                                  ". Estimated output " +
                                  Number(t.q.outputAmount) / (sold ? 1e9 : 1e6) +
                                  " · minimum " +
                                  Number(t.q.minimumAmountOut) / (sold ? 1e9 : 1e6) +
                                  " " +
                                  (sold ? "SOL" : p.symbol) +
                                  ".",
                              };
                            })
                          }
                        >
                          Quote & review
                        </button>
                      </>
                    )}
                  </section>
                )}
                <p className="lm-note">
                  The guard is upgradeable. Lamoo checks the deployed bytes before each signature
                  and again before submission. Anyone can create unrelated tokens with the same
                  name. Verify the mint in the passport.
                </p>
              </div>
              <Checks
                registry={registry}
                d={d}
                config={config}
                source={source}
                passport={p}
                {...(!p
                  ? { change: (limits: Draft["limits"]) => setDraft({ ...draft, limits }) }
                  : {})}
              />
            </div>
          )}
          <section className="lm-directory" id="passports">
            <div className="lm-between">
              <h2>Token Passports</h2>
              <button disabled={!!busy} onClick={reload}>
                Reload ↻
              </button>
            </div>
            <p>Read a live Solana record. No wallet needed.</p>
            <form
              className="lm-search"
              onSubmit={(e) => {
                e.preventDefault();
                go(lookup.trim());
              }}
            >
              <input
                aria-label="Passport address"
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
                placeholder="Passport address"
                required
              />
              <button className="lm-primary" disabled={!!busy || !lookup.trim()}>
                Inspect ↗
              </button>
            </form>
            {directoryError ? (
              <p role="alert">{directoryError}</p>
            ) : !loaded ? (
              <p>Reading {network}…</p>
            ) : records.length === 0 ? (
              <p>No passports found.</p>
            ) : (
              records.map((r) => (
                <button key={r.id} className="lm-record" disabled={!!busy} onClick={() => go(r.id)}>
                  <b>
                    {r.name} · {r.symbol}
                  </b>
                  <span>
                    {names[r.profile]} · {amount(r.bounty)} SOL
                  </span>
                  <span>{short(r.id)}</span>
                  <strong>{r.phase === 1 && r.mask ? "Challengeable" : states[r.phase]} ↗</strong>
                </button>
              ))
            )}
          </section>
        </>
      )}
      <dialog className="lm-dialog" ref={modal} onCancel={() => setReview(undefined)}>
        {review && (
          <>
            <div className="lm-kicker">Signature request / Solana {network}</div>
            <h2>{review.title}</h2>
            <p>{review.description}</p>
            <p>
              Simulated wallet change{" "}
              <b>
                {review.delta > 0 ? "+" : ""}
                {amount(review.delta)} {network} SOL
              </b>{" "}
              including network fees and account rent. Final amounts may vary.
            </p>
            <PublicKey network={network} label="Wallet" value={review.owner} />
            <PublicKey network={network} label="Record" value={review.id} />
            <p className="lm-code">Message / {review.hash}</p>
            {live && (
              <label className="lm-ack">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I
                understand this uses real SOL on mainnet.
              </label>
            )}
            <div className="lm-actions">
              <button onClick={() => setReview(undefined)}>Cancel</button>
              <button
                className="lm-primary"
                onClick={sign}
                disabled={!!busy || (live && !ack) || now - review.created > 55000}
              >
                {now - review.created > 55000 ? "Review expired" : "Sign & submit"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </main>
  );
}
