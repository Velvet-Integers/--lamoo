import { useRef, useState } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { Link, useHydrated } from "@tanstack/react-router";
import { sortedProjects, useLab } from "@/lib/lab/store";
import type { LabEvent } from "@/lib/lab/types";
import { FRAMES, frameByRole, frameNo } from "@/lib/lab/gallery";
import { openViewer } from "@/lib/lab/viewer";
import { Receipt } from "./Receipt";
import { Label, Mark } from "./Wordmark";

const CHAPTERS = [
  {
    n: "01",
    word: "Observe",
    role: "observe",
    body: "Say what you are trying to do. Add a public page, paste its text or import a file. The lab reads only what you give it and shows exactly what it captured, with the source and the time.",
  },
  {
    n: "02",
    word: "Build",
    role: "build",
    body: "Three different working interfaces are wired up for the same task. Your rows are attached by the lab itself, unchanged. Anything it cannot find in your source is removed, never guessed.",
  },
  {
    n: "03",
    word: "Test",
    role: "test",
    body: "Use each one. Checks that really ran, timings that were really measured and your own scores decide. A check that could not run is marked skipped. Nothing is rated for you.",
  },
  {
    n: "04",
    word: "Release",
    role: "release",
    body: "Pick the winner and give it an instruction. It branches into three new versions. Every revision is kept, so you can step back, fork it or send it off as a standalone file.",
  },
] as const;
const LAST = CHAPTERS.length - 1;

/* The cow's question becomes a line: a hook, an eye that observes, three lanes, one branch that climbs. */
const LINE =
  "M40 150 C40 96 76 70 118 70 C162 70 196 98 196 140 C196 176 172 190 150 204 C132 216 124 226 124 250 L124 262 " +
  "M124 300 L300 300 C330 300 340 250 380 250 C420 250 430 300 460 300 C430 300 420 350 380 350 C340 350 330 300 300 300 " +
  "M460 300 L560 300 M560 300 C600 300 600 230 640 230 L800 230 M560 300 L800 300 M560 300 C600 300 600 370 640 370 L800 370 " +
  "M800 300 L880 300 C930 300 930 180 980 180 L1080 180 C1120 180 1120 90 1160 90";

const PROCESS: LabEvent[] = [
  { at: "", label: "You state the task" },
  { at: "", label: "Source captured or supplied", detail: "page, pasted text or file" },
  { at: "", label: "Three interfaces generated" },
  { at: "", label: "Data check", detail: "rows not found in your source are removed" },
  { at: "", label: "Self tests run in each sandbox" },
  { at: "", label: "You try, time and score them" },
  { at: "", label: "Winner selected, then evolved" },
];

export function Story() {
  const ref = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const reduce = useHydrated() && prefersReducedMotion;
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const [active, setActive] = useState(0);
  const [dot, setDot] = useState({ x: 40, y: 150, len: 0, total: 4000 });
  const lab = useLab();
  const last = sortedProjects(lab).find((p) => p.revisions.length > 0);

  useMotionValueEvent(scrollYProgress, "change", (v) => {
    setActive(Math.min(LAST, Math.floor(v * CHAPTERS.length)));
    const path = pathRef.current;
    if (path) {
      const total = path.getTotalLength();
      const len = total * Math.min(1, v * 1.04);
      const pt = path.getPointAtLength(len);
      setDot({ x: pt.x, y: pt.y, len, total });
    }
  });
  const spool = useTransform(scrollYProgress, [0, 1], ["-78%", "0%"]);

  return (
    <section
      id="how"
      ref={ref}
      aria-label="How the lab works"
      className="relative h-[420vh] border-t border-rule"
    >
      <div className="sticky top-14 flex h-[calc(100dvh-3.5rem)] flex-col overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1500px] flex-1 grid-cols-1 gap-6 px-4 pt-8 sm:px-8 lg:grid-cols-[1.25fr_0.75fr] lg:pt-10">
          <div className="relative min-h-0">
            <div className="flex items-center gap-3">
              <Mark />
              <Label>The question travels</Label>
              <span className="label-mono ml-auto text-muted-foreground lg:ml-6">
                {CHAPTERS[active]?.n} / 0{CHAPTERS.length}
              </span>
            </div>
            <div className="relative mt-5 h-[23.5rem] sm:h-[20rem] lg:h-[22rem]">
              {CHAPTERS.map((c, i) => {
                const fi = frameByRole(c.role);
                const f = FRAMES[fi];
                return (
                  <div
                    key={c.n}
                    aria-hidden={i !== active}
                    inert={i !== active}
                    className={`absolute inset-0 transition-all duration-500 ${i === active ? "opacity-100" : i < active ? "-translate-y-6 opacity-0" : "translate-y-6 opacity-0"}`}
                  >
                    <h2 className="display-type text-[19vw] text-ink sm:text-[15vw] lg:text-[11.5vw]">
                      {c.word}
                    </h2>
                    <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-8">
                      <p className="max-w-[46ch] text-[15px] leading-relaxed text-ink/80 sm:text-lg">
                        {c.body}
                      </p>
                      {f && (
                        <button
                          type="button"
                          onClick={() => openViewer(fi)}
                          aria-label={`Open frame ${frameNo(fi)}: ${f.caption}`}
                          className="group flex w-fit shrink-0 items-end gap-3 text-left sm:flex-col sm:items-start sm:gap-2"
                        >
                          <span className="block border border-ink bg-card p-1">
                            <img
                              src={f.src}
                              alt={f.alt}
                              width={f.width}
                              height={f.height}
                              loading="lazy"
                              className="size-24 object-cover sm:size-32 lg:size-36"
                            />
                          </span>
                          <span className="label-mono text-muted-foreground group-hover:text-signal">
                            FR. {frameNo(fi)} <span className="text-signal">▸</span> {f.caption}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <svg
              viewBox="0 0 1200 420"
              className="mt-2 hidden max-h-[26vh] w-full max-w-[900px] text-ink sm:block"
              preserveAspectRatio="xMinYMid meet"
              fill="none"
              aria-hidden="true"
            >
              <path d={LINE} className="stroke-rule" strokeWidth="3" />
              <path
                ref={pathRef}
                d={LINE}
                stroke="currentColor"
                strokeWidth="3"
                {...(reduce ? {} : { strokeDasharray: `${dot.len} ${dot.total}` })}
              />
              <rect x="116" y="274" width="16" height="16" className="fill-ink" />
              <circle cx="380" cy="300" r="14" className="fill-ink" />
              {!reduce && (
                <rect x={dot.x - 9} y={dot.y - 9} width="18" height="18" className="fill-signal" />
              )}
              <g className="fill-muted-foreground font-mono text-[15px] uppercase tracking-[0.14em]">
                <text x="300" y="400">
                  Observe
                </text>
                <text x="640" y="410">
                  Build
                </text>
                <text x="812" y="340">
                  Test
                </text>
                <text x="980" y="220">
                  Release
                </text>
              </g>
            </svg>
          </div>
          <div
            className="relative hidden min-h-0 lg:block"
            aria-label={last ? "Receipt of your last run" : "Illustration of the steps of a run"}
          >
            <div className="relative z-10 h-4 border border-ink bg-ink" />
            <div className="absolute inset-x-3 top-4 bottom-0 overflow-hidden">
              <motion.div style={{ y: reduce ? "0%" : spool }}>
                {last ? (
                  <Receipt
                    title="Last run receipt"
                    sub={last.name}
                    events={last.events.slice(-9)}
                    footer="Actual steps from this browser."
                  />
                ) : (
                  <Receipt
                    title="Process sheet"
                    sub="an illustration, not a run"
                    events={PROCESS}
                    footer="Your own receipt prints here after your first run."
                  />
                )}
              </motion.div>
            </div>
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-[1500px] items-center justify-between gap-4 border-t border-rule px-4 py-3 sm:px-8">
          <div className="flex gap-1.5" aria-hidden="true">
            {CHAPTERS.map((c, i) => (
              <span key={c.n} className={`h-1 w-10 ${i <= active ? "bg-ink" : "bg-rule"}`} />
            ))}
          </div>
          <Link
            to="/"
            hash="top"
            className="label-mono underline underline-offset-4 hover:text-signal"
            onClick={() => requestAnimationFrame(() => document.getElementById("goal")?.focus())}
          >
            Ask your question
          </Link>
        </div>
      </div>
    </section>
  );
}
