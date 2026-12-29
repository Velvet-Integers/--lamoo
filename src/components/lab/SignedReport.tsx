import { useState } from "react";
import {
  buildReport,
  reportMessage,
  sealReport,
  verifyReport,
  type Verdict,
} from "@/lib/lab/account/report";
import { shortAddress } from "@/lib/lab/account/siws";
import type { Connected } from "@/lib/lab/account/wallets";
import { download, slug } from "@/lib/lab/csv";
import { pickFile } from "@/lib/lab/files";
import type { VariantStats } from "@/lib/lab/stats";
import { fmtDate } from "@/lib/lab/url";
import { useWalletStep } from "@/lib/lab/account/useWallet";
import { StepNotes, WalletPick } from "./WalletPick";
import { Label } from "./Wordmark";

const pct = (v: number | null) => (v == null ? "no data" : `${Math.round(v * 100)}%`);

/** Checks a signed report file in this browser. No account, no server. */
export function ReportVerifier() {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [name, setName] = useState("");
  const check = async () => {
    const f = await pickFile(".json");
    if (!f) return;
    setName(f.name);
    try {
      if (f.size > 500_000) throw new Error("too large");
      setVerdict(verifyReport(JSON.parse(await f.text())));
    } catch {
      setVerdict({
        ok: false,
        reason: "format",
        detail: "This file could not be read as a signed ??? report.",
      });
    }
  };
  const r = verdict?.report;
  return (
    <div className="space-y-3">
      <p>Check a signed report file. The check runs in this browser and needs no account.</p>
      <button type="button" className="btn-line" onClick={() => void check()}>
        Verify a signed report
      </button>
      {verdict && (
        <div
          role="status"
          className={`space-y-2 border p-3 ${verdict.ok ? "border-ink" : "border-signal"}`}
        >
          <p className="font-mono text-xs">
            <span className={verdict.ok ? "text-sage-deep" : "text-signal"}>
              {verdict.ok
                ? "SIGNATURE VALID"
                : verdict.reason === "content"
                  ? "CONTENT CHANGED"
                  : verdict.reason === "signature"
                    ? "SIGNATURE INVALID"
                    : "NOT A SIGNED REPORT"}
            </span>{" "}
            · {name}
          </p>
          {!verdict.ok && <p>{verdict.detail}</p>}
          {r && (
            <dl className="space-y-1 font-mono text-xs">
              <div>
                <dt className="inline text-muted-foreground">experiment </dt>
                <dd className="inline break-words">
                  {r.experiment.name} ({r.experiment.id})
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">
                  {verdict.ok ? "signed by " : "claimed signer "}
                </dt>
                <dd className="inline break-all">{r.signer}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">issued </dt>
                <dd className="inline">
                  {fmtDate(r.issuedAt)} on {r.domain}
                </dd>
              </div>
              {verdict.ok && (
                <div>
                  <dt className="inline text-muted-foreground">content sha-256 </dt>
                  <dd className="inline break-all">{verdict.hash}</dd>
                </div>
              )}
              {verdict.ok &&
                r.metrics.map((m) => (
                  <div key={m.variant}>
                    <dt className="inline text-muted-foreground">{m.variant} </dt>
                    <dd className="inline">
                      {m.trials} trials, completion {pct(m.completionRate)}, accuracy{" "}
                      {pct(m.accuracy)}, median{" "}
                      {m.medianSeconds == null ? "no data" : `${m.medianSeconds} s`}
                    </dd>
                  </div>
                ))}
            </dl>
          )}
          {verdict.ok && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Valid means this wallet signed exactly this content and nothing was changed since. It
              does not prove the recorded results are correct or who controls the wallet.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ReportSigner({
  experiment,
  stats,
  reviews,
  counts,
}: {
  experiment: { id: string; name: string; updatedAt: string };
  stats: VariantStats[];
  reviews: { variant: string; decision: string; at: string }[];
  counts: { trials: number; reviews: number };
}) {
  const [open, setOpen] = useState(false);
  const step = useWalletStep();
  const pick = (connect: () => Promise<Connected>, name: string) =>
    void step.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      const report = buildReport({
        domain: window.location.host,
        signer: w.address,
        experiment,
        stats,
        reviews,
        counts,
        issuedAt: new Date().toISOString(),
      });
      say(`Approve the message in ${name} to sign the report as ${shortAddress(w.address)}.`);
      const signed = sealReport(report, await w.sign(reportMessage(report)));
      if (!verifyReport(signed).ok)
        throw new Error(
          "The wallet returned a signature that does not verify. Nothing was exported.",
        );
      download(
        `${slug(experiment.name)}.signed-report.json`,
        JSON.stringify(signed, null, 2),
        "application/json",
      );
      say("Signed report exported.");
    });
  return (
    <section className="border border-ink bg-card">
      <header className="border-b border-ink px-4 py-2.5">
        <Label>Signed report</Label>
      </header>
      <div className="space-y-3 p-4 text-sm">
        <p>
          Export the current metrics and review decisions as a file signed off-chain by a wallet.
          Anyone can check later that the file is unchanged and which wallet signed it. The
          signature is not a transaction, and it does not prove the results are correct.
        </p>
        {open ? (
          <>
            <WalletPick label="Sign report with" busy={step.busy} onPick={pick} />
            <StepNotes status={step.status} error={step.error} />
            <button
              type="button"
              className="label-mono underline underline-offset-4"
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-line"
            disabled={counts.trials === 0}
            title={counts.trials ? undefined : "Record at least one trial first"}
            onClick={() => setOpen(true)}
          >
            Sign and export report
          </button>
        )}
        <div className="border-t border-rule pt-3">
          <ReportVerifier />
        </div>
      </div>
    </section>
  );
}
