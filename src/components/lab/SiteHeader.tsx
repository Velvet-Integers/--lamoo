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
  { to: "/launch", label: "Launchpad" },
  { to: "/drive", label: "Driving test" },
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
        <nav aria-label="Main" className="hidden justify-center gap-3 min-[1420px]:flex 2xl:gap-6">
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
          <a
            href="https://github.com/Velvet-Integers/--lamoo"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View source on GitHub (opens in a new tab)"
            title="GitHub"
            className="flex size-9 shrink-0 items-center justify-center border border-ink text-ink transition-colors hover:border-signal hover:text-signal"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
            </svg>
          </a>
          <button
            type="button"
            onClick={() => setTerminalOpen(true)}
            className="btn-ink h-9 !px-3"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <span aria-hidden="true">&gt;_</span>{" "}
            <span className="sr-only sm:not-sr-only">Terminal</span>
            <span className="keycap hidden sm:inline-flex">^K</span>
          </button>
          <Dialog.Root open={menu} onOpenChange={setMenu}>
            <Dialog.Trigger
              className="btn-line h-9 !px-3 min-[1420px]:hidden"
              aria-label="Open menu"
            >
              Menu
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
              <Dialog.Content
                aria-describedby={undefined}
                className="fixed inset-x-0 top-0 z-50 max-h-dvh overflow-y-auto border-b border-ink bg-background p-5"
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
