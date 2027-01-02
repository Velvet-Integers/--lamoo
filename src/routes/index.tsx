import { createFileRoute, Link } from "@tanstack/react-router";
import { Composer } from "@/components/lab/Composer";
import { DailyTeaser } from "@/components/lab/DailyExtras";
import { HeroPhoto } from "@/components/lab/Photo";
import { Story } from "@/components/lab/Story";
import { TerminalConsole } from "@/components/lab/Terminal";
import { Arrow, Label, Mark, Wordmark } from "@/components/lab/Wordmark";
import { utcDay } from "@/lib/lab/daily/engine";
import { setTerminalOpen } from "@/lib/lab/terminal";

const DESCRIPTION =
  "Describe a problem or bring a website. Try three working solutions and evolve the best one.";

export const Route = createFileRoute("/")({
  loader: () => ({ today: utcDay(Date.now()) }),
  head: () => ({
    meta: [
      { title: "??? · Autonomous software lab" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "??? · What doesn't make sense?" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { today } = Route.useLoaderData();
  return (
    <main id="top">
      <section
        aria-label="Start"
        className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-[1500px] flex-col overflow-x-clip px-4 sm:px-8"
      >
        <div className="grid grid-cols-1 gap-x-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <DailyTeaser today={today} />
          <Link
            to="/launch"
            className="mt-2 flex items-center justify-between gap-3 border border-ink bg-terminal px-3 py-2 text-sm font-semibold text-terminal-acid transition-colors hover:bg-ink sm:mt-3 sm:gap-5 sm:px-4 sm:text-base"
          >
            <span>Lean 4 launchpad</span>
            <Arrow />
          </Link>
          <Link
            to="/drive"
            className="mt-2 flex items-center justify-between gap-3 border border-ink bg-sage px-3 py-2 text-sm font-semibold transition-colors hover:bg-terminal-acid sm:mt-3 sm:gap-5 sm:px-4 sm:text-base"
            data-testid="drive-link"
          >
            <span>The Agent Driving Test</span>
            <Arrow />
          </Link>
        </div>
        <div className="grid flex-1 grid-cols-[minmax(0,0.65fr)_minmax(0,1fr)] items-center gap-x-4 gap-y-6 py-6 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-x-16 lg:py-10">
          <div className="rise-in col-start-1 row-start-1 flex items-center gap-3 self-end lg:self-auto lg:hidden">
            <Mark />
            <Label>Autonomous software lab</Label>
          </div>
          <div className="rise-in col-start-2 row-start-1 px-2 pb-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-6 lg:pb-0">
            <HeroPhoto />
          </div>
          <div className="col-span-2 row-start-2 lg:col-span-1 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            <div className="rise-in hidden items-center gap-3 lg:flex">
              <Mark />
              <Label>Autonomous software lab</Label>
            </div>
            <h1
              className="display-type rise-in mt-0 text-[15.5vw] text-ink sm:text-[12vw] lg:mt-7 lg:text-[clamp(4.5rem,8.1vw,9.25rem)]"
              style={{ animationDelay: "60ms" }}
            >
              <span className="block whitespace-nowrap">What doesn’t</span>
              <span className="block whitespace-nowrap">
                make sense?
                <span aria-hidden="true" className="caret-block ml-[0.08em] translate-y-[0.04em]" />
              </span>
            </h1>
            <p
              className="rise-in mt-6 max-w-[34ch] text-lg leading-snug text-ink/80 sm:text-xl lg:mt-8 lg:text-[1.35rem]"
              style={{ animationDelay: "120ms" }}
            >
              {DESCRIPTION}
            </p>
            <div className="rise-in mt-6 lg:mt-9" style={{ animationDelay: "180ms" }}>
              <Composer />
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-rule py-3">
          <a href="#how" className="label-mono flex items-center gap-2 hover:text-signal">
            <span className="cue-drop inline-flex">
              <Arrow dir="down" />
            </span>
            Scroll: how it works
          </a>
          <div className="flex items-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => document.getElementById("goal")?.focus()}
              className="label-mono hidden items-center gap-2 hover:text-signal sm:flex"
            >
              <span className="keycap">/</span> Task
            </button>
            <Link
              to="/gallery"
              className="label-mono hidden items-center gap-2 hover:text-signal sm:flex"
            >
              <span className="keycap">G</span> Gallery
            </Link>
            <button
              type="button"
              onClick={() => setTerminalOpen(true)}
              className="label-mono flex items-center gap-2 hover:text-signal"
            >
              <span className="keycap">^K</span> Terminal
            </button>
          </div>
        </div>
      </section>

      <Story />

      <section aria-label="Terminal" className="bg-terminal text-terminal-foreground">
        <div className="mx-auto grid max-w-[1500px] gap-10 px-4 py-16 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:py-24">
          <div>
            <div className="flex items-center gap-3">
              <Mark />
              <Label className="text-terminal-muted">Operate</Label>
            </div>
            <h2 className="display-type mt-6 text-[13vw] sm:text-7xl lg:text-[5.5rem]">
              Type it.
              <br />
              It runs.
            </h2>
            <p className="mt-6 max-w-[40ch] text-lg text-terminal-muted">
              The same lab, driven from one line. Create an agent, import a file, reopen saved work
              or export a winner. Every command below is live.
            </p>
            <dl className="mt-8 grid max-w-sm grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 font-mono text-xs text-terminal-muted">
              <dt>
                <span className="keycap">^K</span>
              </dt>
              <dd>open the terminal anywhere</dd>
              <dt>
                <span className="keycap">↑</span> <span className="keycap">↓</span>
              </dt>
              <dd>walk through your history</dd>
              <dt>
                <span className="keycap">Tab</span>
              </dt>
              <dd>complete a command</dd>
              <dt>
                <span className="keycap">Esc</span>
              </dt>
              <dd>close it</dd>
            </dl>
          </div>
          <div className="flex min-h-[440px] flex-col border border-terminal-rule">
            <div className="flex items-center justify-between border-b border-terminal-rule px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-terminal-muted sm:px-6">
              <span>&gt;_ lab console</span>
              <span>help · new · import · list · open · export</span>
            </div>
            <TerminalConsole tall />
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4 px-4 py-8 sm:px-8">
        <Wordmark className="h-5" />
        <nav aria-label="Footer" className="flex flex-wrap gap-6">
          <Link to="/daily" className="label-mono hover:text-signal">
            Daily
          </Link>
          <Link to="/gallery" className="label-mono hover:text-signal">
            Gallery
          </Link>
          <Link to="/enterprise" className="label-mono hover:text-signal">
            Enterprise
          </Link>
          <Link to="/work" className="label-mono hover:text-signal">
            My work
          </Link>
        </nav>
        <span className="label-mono text-muted-foreground">
          Guest work stays in this browser until you sign in.
        </span>
      </footer>
    </main>
  );
}
