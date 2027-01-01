import { useState } from "react";
import { comparePeer, peerCode, MAX_PEER_CODE } from "@/lib/lab/daily-peer";
import { CONFIDENCE } from "@/lib/lab/daily/engine";

export function PeerReview({
  variant,
  options,
  me,
  confidence,
  correct,
}: {
  variant: string;
  options: readonly string[];
  me: number;
  confidence: number | null;
  correct: number;
}) {
  const mine = peerCode(variant, me, confidence);
  const [raw, setRaw] = useState("");
  const [status, setStatus] = useState("");
  const result = raw ? comparePeer(raw, variant, options.length) : null;
  const line = (index: number, level: number | null) =>
    [
      options[index],
      CONFIDENCE.find((c) => c.value === level)?.label ?? "No confidence set",
      index === correct ? "Correct" : "Missed",
    ].join(" · ");
  return (
    <details className="border-t border-rule py-4">
      <summary className="cursor-pointer font-semibold">Compare with a friend</summary>
      <p className="my-3 text-sm">
        Play the same challenge first. This code shows your prediction and confidence. Exchange
        codes only if you both want to compare. They stay in this tab.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Your result code"
          className="min-w-0 flex-1 border border-rule p-3 font-mono text-xs"
          readOnly
          onFocus={(e) => e.target.select()}
          value={mine}
        />
        <button
          type="button"
          className="bg-ink px-4 py-3 text-sm text-paper"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(mine);
              setStatus("Result code copied.");
            } catch {
              setStatus("Select and copy your result code above.");
            }
          }}
        >
          Copy my result
        </button>
      </div>
      <div className="text-sm" role="status">
        {status}
      </div>
      <label className="mt-4 block text-sm">
        Friend's result code
        <input
          className="mt-1 w-full min-w-0 border border-rule p-3 font-mono"
          value={raw}
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_PEER_CODE}
          onChange={(event) => setRaw(event.target.value)}
        />
      </label>
      <div className="mt-3 text-sm" aria-live="polite">
        {result &&
          ("error" in result ? (
            result.error
          ) : (
            <>
              <div>
                <strong>You</strong> · {line(me, confidence)}
              </div>
              <div>
                <strong>Friend</strong> · {line(result.pick, result.confidence)}
              </div>
              <div className="mt-2 text-xs">Self-reported. No votes recorded.</div>
            </>
          ))}
      </div>
    </details>
  );
}
