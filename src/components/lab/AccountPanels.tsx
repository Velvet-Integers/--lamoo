import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  legacyToken,
  migrateWith,
  proofFor,
  recoverWith,
  registerRecovery,
  revokeRecoveryWith,
  signInWith,
  stopFollowing,
  type Proof,
} from "@/lib/lab/account/flows";
import { shortAddress } from "@/lib/lab/account/siws";
import type { Connected } from "@/lib/lab/account/wallets";
import { getSyncError, signOutAccount, syncNow, type Account } from "@/lib/lab/cloud";
import { useWalletStep } from "@/lib/lab/account/useWallet";
import { StepNotes, WalletPick } from "./WalletPick";
import { Label } from "./Wordmark";

type Pick = (connect: () => Promise<Connected>, name: string) => void;
const NOT_A_TRANSACTION =
  "You sign a short text message. It is not a transaction, moves no funds and approves no tokens.";

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-ink bg-card">
      <header className="border-b border-ink px-4 py-2.5">
        <Label>{title}</Label>
      </header>
      <div className="space-y-3 p-4 text-sm">{children}</div>
    </section>
  );
}

export function SignInPanel() {
  const step = useWalletStep();
  const pick: Pick = (connect, name) =>
    void step.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      say(
        `Connected ${shortAddress(w.address)}. You are not signed in yet. Approve the message in ${name}.`,
      );
      await signInWith(w);
    });
  return (
    <Panel title="01 Connect, then sign">
      <p>
        Connecting shares only your public address and never signs you in on its own. You are signed
        in after the wallet signs a one-time message from this site. {NOT_A_TRANSACTION}
      </p>
      <WalletPick label="Connect" busy={step.busy} onPick={pick} />
      <StepNotes status={step.status} error={step.error} />
      <p className="font-mono text-[11px] text-muted-foreground">
        Works with Phantom, Solflare and other Solana wallets that can sign messages. A new wallet
        starts a new private account. No email is collected.
      </p>
    </Panel>
  );
}

/** Shown only when this browser still holds a valid session from the earlier email or Google sign-in. */
export function MigratePanel() {
  const [found, setFound] = useState(false);
  const step = useWalletStep();
  useEffect(() => {
    void legacyToken().then((t) => setFound(Boolean(t)));
  }, []);
  if (!found) return null;
  const pick: Pick = (connect, name) =>
    void step.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      say(
        `Connected ${shortAddress(w.address)}. Approve the message in ${name} to move your account.`,
      );
      await migrateWith(w);
      toast("Your account now belongs to this wallet. Your work is unchanged.");
    });
  return (
    <Panel title="Earlier account found">
      <p>
        This browser is still signed in to an account made before wallet sign-in. You can move it to
        a wallet now and keep all its work. Nothing moves unless you choose a wallet here and sign.
        Use a wallet that has not signed in to ??? before.
      </p>
      <WalletPick label="Move account to" busy={step.busy} onPick={pick} />
      <StepNotes status={step.status} error={step.error} />
    </Panel>
  );
}

/** Primary wallet lost: the recovery wallet and a new wallet each sign once. */
export function RecoverPanel() {
  const [open, setOpen] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [next, setNext] = useState<{ wallet: Connected; proof: Proof } | null>(null);
  const step = useWalletStep();
  const reset = () => {
    setRecovery("");
    setNext(null);
  };
  const pick: Pick = (connect, name) =>
    void step.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      if (!recovery) {
        setRecovery(w.address);
        return say(`Recovery wallet ${shortAddress(w.address)} noted. Nothing was signed yet.`);
      }
      if (!next) {
        if (w.address === recovery)
          throw new Error(
            "That is the recovery wallet. Switch the wallet to the new account you want as primary, then choose it again.",
          );
        say(`Approve the message in ${name} with the new wallet ${shortAddress(w.address)}.`);
        const proof = await proofFor(w, "recover-new-primary", recovery);
        setNext({ wallet: w, proof });
        return say("New primary wallet signed. One signature left.");
      }
      if (w.address !== recovery)
        throw new Error(
          `Switch the wallet back to the recovery wallet ${shortAddress(recovery)}, then choose it again.`,
        );
      say(`Approve the message in ${name} with the recovery wallet.`);
      try {
        await recoverWith(next.wallet, {
          recovery: await proofFor(w, "recover", next.wallet.address),
          next: next.proof,
        });
        toast("Account recovered. Every earlier session was ended.");
      } catch (e) {
        reset();
        throw e;
      }
    });
  if (!open)
    return (
      <button
        type="button"
        className="label-mono underline underline-offset-4"
        onClick={() => setOpen(true)}
      >
        Lost your primary wallet? Recover the account
      </button>
    );
  const at = !recovery ? 1 : !next ? 2 : 3;
  return (
    <Panel title="Recover an account">
      <p>
        Use this only if you registered a recovery wallet earlier. Both wallets sign once. The new
        wallet becomes the primary wallet, the lost one stops working for this account, and every
        earlier session ends. {NOT_A_TRANSACTION}
      </p>
      <ol className="list-inside list-decimal space-y-1 font-mono text-xs">
        <li className={at === 1 ? "text-ink" : "text-muted-foreground"}>
          Connect the recovery wallet{recovery ? `: ${shortAddress(recovery)}` : ""}
        </li>
        <li className={at === 2 ? "text-ink" : "text-muted-foreground"}>
          Switch to the new primary wallet and sign
          {next ? `: ${shortAddress(next.wallet.address)}` : ""}
        </li>
        <li className={at === 3 ? "text-ink" : "text-muted-foreground"}>
          Switch back to the recovery wallet and sign
        </li>
      </ol>
      <WalletPick
        label={
          at === 1
            ? "Recovery wallet"
            : at === 2
              ? "New primary wallet"
              : "Sign with recovery wallet"
        }
        busy={step.busy}
        onPick={pick}
      />
      <StepNotes status={step.status} error={step.error} />
      <div className="flex flex-wrap gap-3">
        {recovery && (
          <button type="button" className="label-mono underline underline-offset-4" onClick={reset}>
            Start again
          </button>
        )}
        <button
          type="button"
          className="label-mono underline underline-offset-4"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          Close
        </button>
      </div>
    </Panel>
  );
}

function RecoverySetup({ user, onDone }: { user: Account; onDone: () => void }) {
  const [recovery, setRecovery] = useState<{ address: string; proof: Proof } | null>(null);
  const step = useWalletStep();
  const pick: Pick = (connect, name) =>
    void step.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      if (!recovery) {
        if (w.address === user.address)
          throw new Error(
            "That is your primary wallet. Choose a second wallet app or browser extension for recovery.",
          );
        say(`Approve the message in ${name} with the recovery wallet ${shortAddress(w.address)}.`);
        const proof = await proofFor(w, "recovery-accept", user.address);
        setRecovery({ address: w.address, proof });
        return say("Recovery wallet signed. Now confirm with your primary wallet.");
      }
      if (w.address !== user.address)
        throw new Error(
          `Switch the wallet back to your primary wallet ${shortAddress(user.address)}, then choose it again.`,
        );
      say(`Approve the message in ${name} with your primary wallet.`);
      try {
        await registerRecovery(
          await proofFor(w, "recovery-register", recovery.address),
          recovery.proof,
        );
        toast("Recovery wallet saved.");
        onDone();
      } catch (e) {
        setRecovery(null);
        throw e;
      }
    });
  return (
    <div className="space-y-3 border border-ink p-3">
      <ol className="list-inside list-decimal space-y-1 font-mono text-xs">
        <li className={recovery ? "text-muted-foreground" : "text-ink"}>
          Keep your primary wallet connected. Use a second wallet app or extension to sign for
          recovery
          {recovery ? `: ${shortAddress(recovery.address)}` : ""}
        </li>
        <li className={recovery ? "text-ink" : "text-muted-foreground"}>
          Confirm with your connected primary wallet
        </li>
      </ol>
      <WalletPick
        label={recovery ? "Confirm with primary wallet" : "Recovery wallet"}
        busy={step.busy}
        onPick={pick}
      />
      <StepNotes status={step.status} error={step.error} />
      <button type="button" className="label-mono underline underline-offset-4" onClick={onDone}>
        Cancel
      </button>
    </div>
  );
}

export function AccountPanel({ user }: { user: Account }) {
  const [setup, setSetup] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [unsynced, setUnsynced] = useState<null | boolean>(null);
  const [error, setError] = useState("");
  const remove = useWalletStep();
  const signOut = async (everywhere: boolean, force = false) => {
    setError("");
    if (!force) {
      await syncNow();
      if (getSyncError()) return setUnsynced(everywhere);
    }
    setUnsynced(null);
    try {
      stopFollowing();
      await signOutAccount(everywhere);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign out did not finish.");
    }
  };
  const pickRemove: Pick = (connect, name) =>
    void remove.run(async (say) => {
      say(`Waiting for ${name} to connect`);
      const w = await connect();
      if (w.address !== user.address)
        throw new Error(
          `Switch the wallet to your primary wallet ${shortAddress(user.address)}, then choose it again.`,
        );
      say(`Approve the message in ${name}.`);
      await revokeRecoveryWith(w);
      setRemoving(false);
      toast("Recovery wallet removed.");
    });
  return (
    <div className="space-y-6">
      <Panel title="Signed in">
        <dl className="space-y-3">
          <div>
            <dt>
              <Label>Primary wallet</Label>
            </dt>
            <dd className="mt-1 break-all font-mono text-xs">{user.address}</dd>
          </div>
          <div>
            <dt>
              <Label>Recovery wallet</Label>
            </dt>
            <dd className="mt-1 break-all font-mono text-xs">
              {user.recovery ?? "none registered"}
            </dd>
          </div>
          {user.operator && (
            <div>
              <dt>
                <Label>Role</Label>
              </dt>
              <dd className="mt-1 font-mono text-xs">Operator wallet of this deployment</dd>
            </div>
          )}
        </dl>
        <p className="font-mono text-[11px] text-muted-foreground">
          Your agents and experiments belong to a private account id tied to this wallet. The
          address is shown to teammates you work with; the id is never shown.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link to="/work" className="btn-ink">
            Open my work
          </Link>
          <button type="button" className="btn-line" onClick={() => void signOut(false)}>
            Sign out
          </button>
          <button type="button" className="btn-line" onClick={() => void signOut(true)}>
            Sign out on every device
          </button>
        </div>
        {unsynced !== null && (
          <div role="alert" className="border border-signal p-3">
            <p>
              The last changes could not be synced. Signing out now removes them from this browser
              for good.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-ink !border-signal !bg-signal"
                onClick={() => void signOut(unsynced, true)}
              >
                Sign out and discard them
              </button>
              <button type="button" className="btn-line" onClick={() => setUnsynced(null)}>
                Stay signed in
              </button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="font-mono text-xs text-signal">
            ! {error}
          </p>
        )}
      </Panel>

      <Panel title="Recovery wallet">
        <p>
          A recovery wallet is a second wallet that can hand this account to a new primary wallet if
          the first is lost. It cannot sign in or read your work by itself, and it must be a wallet
          that has never signed in to ???.
        </p>
        <ol className="list-inside list-decimal space-y-1 text-sm">
          <li>
            Register it here while you still have your primary wallet. Both wallets sign once.
          </li>
          <li>Keep its secret phrase somewhere separate from the primary wallet.</li>
          <li>
            If the primary wallet is lost, open this page signed out, choose Recover the account,
            and sign with the recovery wallet and a new wallet.
          </li>
          <li>
            The new wallet becomes primary, the lost wallet loses access, and every earlier session
            ends. Operator access does not carry over to the new wallet.
          </li>
        </ol>
        <p className="font-mono text-[11px] text-muted-foreground">
          Without a recovery wallet, losing the primary wallet means losing access to the synced
          account. Nobody can restore it for you.
        </p>
        {setup ? (
          <RecoverySetup user={user} onDone={() => setSetup(false)} />
        ) : removing ? (
          <div className="space-y-3 border border-signal p-3">
            <p>
              Removing it means a lost primary wallet can no longer be replaced. Confirm with your
              primary wallet.
            </p>
            <WalletPick
              label="Confirm with primary wallet"
              busy={remove.busy}
              onPick={pickRemove}
            />
            <StepNotes status={remove.status} error={remove.error} />
            <button
              type="button"
              className="label-mono underline underline-offset-4"
              onClick={() => setRemoving(false)}
            >
              Keep it
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-line" onClick={() => setSetup(true)}>
              {user.recovery ? "Replace recovery wallet" : "Add a recovery wallet"}
            </button>
            {user.recovery && (
              <button type="button" className="btn-line" onClick={() => setRemoving(true)}>
                Remove recovery wallet
              </button>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
