import { useState } from "react";
import { Link } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Wordmark } from "./Wordmark";
import { shortAddress } from "@/lib/lab/account/siws";
import { useUser } from "@/lib/lab/cloud";
import { FRAMES } from "@/lib/lab/gallery";
import { setTerminalOpen } from "@/lib/lab/terminal";

const LINKS = [
  { to: "/", label: "Lab" },
  { to: "/gallery", label: "Gallery" },
  { to: "/enterprise", label: "Enterprise" },
  { to: "/sol2lean", label: "Solana" },
  { to: "/connect", label: "Connect" },
  { to: "/work", label: "My work" },
] as const;

export function SiteHeader() {
  const [menu, setMenu] = useState(false);
  const { user, ready } = useUser();
  const account = !ready ? "" : user ? shortAddress(user.address) : "Connect wallet";
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-background/95 backdrop-blur-sm">
      <div className="mx-auto grid h-14 max-w-[1500px] grid-cols-[auto_1fr_auto] items-center gap-4 px-4 sm:px-8">
        <Link to="/" aria-label="??? home" className="flex items-center gap-2.5 text-ink">
          <img
            src={FRAMES[0]?.src}
            alt=""
            width={28}
            height={28}
            className="size-7 border border-ink object-cover"
          />
          <Wordmark className="h-6" />
        </Link>
        <nav aria-label="Main" className="hidden justify-center gap-3 lg:flex xl:gap-8">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              activeOptions={{ exact: l.to === "/" }}
              className="label-mono border-b border-transparent py-1 text-muted-foreground transition-colors hover:text-ink"
              activeProps={{ className: "!text-ink !border-signal" }}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="col-start-3 flex items-center justify-end gap-2">
          {account && (
            <Link
              to="/auth"
              aria-label={user ? `Account, wallet ${user.address}` : "Connect wallet"}
              className="label-mono hidden border-b border-transparent py-1 text-muted-foreground hover:text-ink sm:inline"
              activeProps={{ className: "!text-ink !border-signal" }}
            >
              {account}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setTerminalOpen(true)}
            className="btn-ink h-9 !px-3"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <span aria-hidden="true">&gt;_</span> Terminal
            <span className="keycap hidden sm:inline-flex">^K</span>
          </button>
          <Dialog.Root open={menu} onOpenChange={setMenu}>
            <Dialog.Trigger className="btn-line h-9 !px-3 lg:hidden" aria-label="Open menu">
              Menu
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
              <Dialog.Content
                aria-describedby={undefined}
                className="fixed inset-x-0 top-0 z-50 border-b border-ink bg-background p-5"
              >
                <div className="mb-6 flex items-center justify-between">
                  <Dialog.Title className="label-mono">Menu</Dialog.Title>
                  <Dialog.Close className="label-mono underline underline-offset-4">
                    Close
                  </Dialog.Close>
                </div>
                <nav aria-label="Mobile" className="flex flex-col">
                  {LINKS.map((l) => (
                    <Link
                      key={l.to}
                      to={l.to}
                      onClick={() => setMenu(false)}
                      className="display-type border-t border-rule py-4 text-4xl"
                      activeOptions={{ exact: l.to === "/" }}
                      activeProps={{ className: "text-signal" }}
                    >
                      {l.label}
                    </Link>
                  ))}
                  {account && (
                    <Link
                      to="/auth"
                      onClick={() => setMenu(false)}
                      className="label-mono border-t border-rule py-4"
                      activeProps={{ className: "text-signal" }}
                    >
                      {user ? `Account ${account}` : account}
                    </Link>
                  )}
                </nav>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
