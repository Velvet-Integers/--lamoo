import type { Connected } from "@/lib/lab/account/wallets";
import { useWalletOptions } from "@/lib/lab/account/useWallet";
import { Arrow } from "./Wordmark";
export function StepNotes({ status, error }: { status: string; error: string }) {
  return (
    <>
      {status && (
        <p role="status" className="font-mono text-xs text-sage-deep">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="font-mono text-xs text-signal">
          ! {error}
        </p>
      )}
    </>
  );
}

/** One button per wallet found. Choosing one only connects it; the caller decides what gets signed. */
export function WalletPick({
  label,
  busy,
  onPick,
}: {
  label: string;
  busy: boolean;
  onPick: (connect: () => Promise<Connected>, name: string) => void;
}) {
  const { options, looked } = useWalletOptions();
  const here = typeof window !== "undefined" ? window.location.href : "";
  if (!looked) return null;
  if (options.length === 0)
    return (
      <div className="space-y-2 border border-dashed border-ink p-3 text-sm">
        <p>
          No Solana wallet was found in this browser. Install Phantom or Solflare, unlock it, then
          reload this page.
        </p>
        <p className="font-mono text-xs text-muted-foreground">
          On a phone, open this page inside the wallet app's own browser:
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            className="btn-line"
            href={`https://phantom.app/ul/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(here)}`}
          >
            Open in Phantom
          </a>
          <a
            className="btn-line"
            href={`https://solflare.com/ul/v1/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(here)}`}
          >
            Open in Solflare
          </a>
        </div>
      </div>
    );
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          disabled={busy}
          className="btn-ink w-full justify-between"
          onClick={() => onPick(o.connect, o.name)}
        >
          <span>
            {label}: {o.name}
          </span>{" "}
          <Arrow />
        </button>
      ))}
    </div>
  );
}
