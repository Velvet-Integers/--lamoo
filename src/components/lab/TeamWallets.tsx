import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isAddress, shortAddress } from "@/lib/lab/account/siws";
import {
  acceptWalletInvite,
  declineWalletInvite,
  fetchIncomingInvites,
  fetchWalletInvites,
  inviteWallet,
  revokeWalletInvite,
  useUser,
} from "@/lib/lab/cloud";
import { fmtDate } from "@/lib/lab/url";
import { Label } from "./Wordmark";

const ROLES = [
  {
    id: "contributor",
    label: "Contributor",
    note: "views everything and records own trials and reviews",
  },
  { id: "observer", label: "Observer", note: "views everything, records nothing" },
] as const;
type Role = (typeof ROLES)[number]["id"];
const say = (e: unknown, fallback: string) =>
  toast.error(e instanceof Error ? e.message : fallback);

/** Owner side: invite one exact wallet address with a role, see open invitations, revoke them. */
export function WalletInvites({
  experimentId,
  rows,
}: {
  experimentId: string;
  rows: number | undefined;
}) {
  const queryClient = useQueryClient();
  const [address, setAddress] = useState("");
  const [role, setRole] = useState<Role>("contributor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invites = useQuery({
    queryKey: ["wallet-invites", experimentId],
    queryFn: () => fetchWalletInvites(experimentId),
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["wallet-invites", experimentId] }),
      queryClient.invalidateQueries({ queryKey: ["members", experimentId] }),
    ]);
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError("");
    const a = address.trim();
    if (!isAddress(a)) return setError("Enter a full Solana wallet address.");
    setBusy(true);
    try {
      await inviteWallet(experimentId, a, role);
      setAddress("");
      await refresh();
      toast(
        `Invitation saved for ${shortAddress(a)}. It appears for that wallet when it signs in here.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "The invitation could not be created.");
    } finally {
      setBusy(false);
    }
  };
  const open = (invites.data ?? []).filter((i) => !i.accepted);
  return (
    <div className="space-y-3 border-t border-rule pt-3">
      <Label>Invite a wallet address</Label>
      <p>
        Only the account whose primary wallet is this exact address can accept. This saves the
        experiment to your private account storage and lets them read all of it
        {rows ? `, including all ${rows} data rows` : ""}.
      </p>
      <form onSubmit={(ev) => void submit(ev)} className="space-y-2">
        <input
          className="field-line font-mono text-xs"
          aria-label="Wallet address to invite"
          placeholder="Solana wallet address"
          value={address}
          maxLength={44}
          spellCheck={false}
          autoComplete="off"
          onChange={(ev) => setAddress(ev.target.value)}
        />
        <div role="radiogroup" aria-label="Role" className="flex flex-wrap">
          {ROLES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={role === r.id}
              title={r.note}
              onClick={() => setRole(r.id)}
              className={`-ml-px border border-ink px-3 py-2 font-mono text-xs uppercase tracking-[0.06em] first:ml-0 ${role === r.id ? "bg-ink text-paper" : "hover:bg-paper-deep"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          {ROLES.find((r) => r.id === role)?.label}: {ROLES.find((r) => r.id === role)?.note}.
        </p>
        <button className="btn-ink" disabled={busy || !address.trim()}>
          Invite wallet
        </button>
        {error && (
          <p role="alert" className="font-mono text-xs text-signal">
            ! {error}
          </p>
        )}
      </form>
      {invites.error && (
        <p role="alert" className="font-mono text-xs text-signal">
          ! {invites.error.message}
        </p>
      )}
      {open.length > 0 && (
        <div>
          <Label>Open invitations</Label>
          <ul className="mt-1 divide-y divide-rule font-mono text-xs">
            {open.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 break-all">
                  {i.address} · {i.role}
                </span>
                <button
                  type="button"
                  className="label-mono shrink-0 text-signal underline underline-offset-4"
                  onClick={() =>
                    void revokeWalletInvite(i.id).then(refresh, (e: unknown) =>
                      say(e, "Revoke failed."),
                    )
                  }
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Invitations addressed to the signed-in wallet. Nothing is joined until Accept is pressed. */
export function IncomingInvites() {
  const { user } = useUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const incoming = useQuery({
    queryKey: ["incoming-invites", user?.id],
    queryFn: fetchIncomingInvites,
    enabled: Boolean(user),
  });
  if (!user) return null;
  if (incoming.error)
    return (
      <p role="alert" className="mt-6 font-mono text-xs text-signal">
        ! {incoming.error.message}
      </p>
    );
  if (!incoming.data?.length) return null;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["incoming-invites"] }),
      queryClient.invalidateQueries({ queryKey: ["joined"] }),
    ]);
  return (
    <section
      aria-label="Invitations for your wallet"
      className="mb-10 border border-signal bg-card"
    >
      <header className="border-b border-signal px-4 py-2.5">
        <Label>Invitations for your wallet</Label>
      </header>
      <ul className="divide-y divide-rule px-4">
        {incoming.data.map((i) => (
          <li key={i.id} className="space-y-2 py-3 text-sm">
            <p className="display-type break-words text-2xl">{i.name || "Untitled experiment"}</p>
            <p className="font-mono text-xs text-muted-foreground">
              as {i.role} · from {i.from ? shortAddress(i.from) : "the owner"} · {fmtDate(i.at)}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-ink"
                onClick={() =>
                  void acceptWalletInvite(i.id, "").then(
                    async (id) => {
                      await refresh();
                      void navigate({ to: "/enterprise/$id", params: { id } });
                    },
                    (e: unknown) => say(e, "Accept failed."),
                  )
                }
              >
                Accept
              </button>
              <button
                type="button"
                className="btn-line"
                onClick={() =>
                  void declineWalletInvite(i.id).then(refresh, (e: unknown) =>
                    say(e, "Decline failed."),
                  )
                }
              >
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
