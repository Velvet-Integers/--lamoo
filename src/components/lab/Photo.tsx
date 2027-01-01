import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useHydrated } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { ASCII_SIZE, focusPhoto, loadPlate, type Plate } from "@/lib/lab/ascii";
import { FRAMES, frameCount, frameNo, wrapIndex, type Frame } from "@/lib/lab/gallery";
import {
  closeViewer,
  openViewer,
  setFrame,
  setPrintMode,
  stepFrame,
  useViewer,
  type PrintMode,
} from "@/lib/lab/viewer";
import { Arrow, Crosshair } from "./Wordmark";

/** Compact, labelled PHOTO / ASCII switch. */
export function ModeToggle({
  dark = false,
  className = "",
}: {
  dark?: boolean;
  className?: string;
}) {
  const { mode } = useViewer();
  const on = dark ? "bg-terminal-foreground text-terminal" : "bg-ink text-paper";
  const off = dark
    ? "text-terminal-muted hover:text-terminal-foreground"
    : "text-muted-foreground hover:text-ink";
  return (
    <div
      role="group"
      aria-label="Print mode"
      className={`inline-flex border ${dark ? "border-terminal-rule" : "border-ink"} ${className}`}
    >
      {(["photo", "ascii"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => setPrintMode(m)}
          className={`px-2 py-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] sm:px-2.5 sm:text-[11px] ${mode === m ? on : off}`}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

/**
 * One print surface. PHOTO shows the original. ASCII draws its cached character plate over it and
 * reveals the colour original through a lens under the pointer. The image always stays underneath.
 */
export function Print({
  frame,
  mode,
  priority = false,
  interactive = true,
}: {
  frame: Frame;
  mode: PrintMode;
  priority?: boolean;
  interactive?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const reduce = useHydrated() && prefersReducedMotion;
  const canvas = useRef<HTMLCanvasElement>(null);
  const focus = useRef<{ u: number; v: number } | null>(null);
  const pressed = useRef(false);
  const raf = useRef(0);
  const [plate, setPlate] = useState<{ src: string; plate: Plate | null } | null>(null);
  const [wipe, setWipe] = useState(0);
  const was = useRef(mode === "ascii");
  const ready = plate?.src === frame.src ? plate.plate : undefined;
  const ascii = mode === "ascii";

  const draw = () => {
    raf.current = 0;
    const c = canvas.current;
    if (!c || !ready) return;
    focusPhoto(c, ready.art, ready.img, focus.current?.u ?? null, focus.current?.v ?? null);
  };
  const schedule = () => {
    if (!raf.current) raf.current = requestAnimationFrame(draw);
  };

  useEffect(() => {
    if (!ascii) return;
    let live = true;
    void loadPlate(frame.src).then((p) => live && setPlate({ src: frame.src, plate: p }));
    return () => {
      live = false;
    };
  }, [ascii, frame.src]);

  useEffect(() => {
    focus.current = null;
    if (ascii && ready) draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ascii, ready]);

  useEffect(() => {
    if (was.current === ascii) return;
    was.current = ascii;
    if (!reduce) setWipe((n) => n + 1);
    if (!ascii) focus.current = null;
  }, [ascii, reduce]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const u = e.nativeEvent.offsetX / el.clientWidth;
    const v = e.nativeEvent.offsetY / el.clientHeight;
    focus.current = { u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)) };
    schedule();
  };
  const live = interactive && ascii && Boolean(ready);
  const failed = ascii && plate?.src === frame.src && plate.plate === null;

  return (
    <div
      className="relative aspect-square w-full overflow-hidden bg-paper-deep"
      data-print-mode={ascii && ready ? "ascii" : "photo"}
      onPointerDown={
        live
          ? (e) => {
              pressed.current = true;
              point(e);
            }
          : undefined
      }
      onPointerMove={
        live
          ? (e) => {
              if (e.pointerType === "mouse" ? !reduce : pressed.current) point(e);
            }
          : undefined
      }
      onPointerUp={
        live
          ? () => {
              pressed.current = false;
            }
          : undefined
      }
      onPointerCancel={
        live
          ? () => {
              pressed.current = false;
            }
          : undefined
      }
      onPointerLeave={
        live
          ? (e) => {
              if (e.pointerType === "mouse") {
                focus.current = null;
                schedule();
              }
            }
          : undefined
      }
    >
      <img
        src={frame.src}
        alt={frame.alt}
        width={frame.width}
        height={frame.height}
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        className="pointer-events-none block size-full object-contain"
      />
      <canvas
        ref={canvas}
        width={ASCII_SIZE}
        height={ASCII_SIZE}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
        style={{
          clipPath: ascii && ready ? "inset(0 0 0 0)" : "inset(0 0 100% 0)",
          transition: reduce ? "none" : "clip-path 420ms linear",
        }}
      />
      {wipe > 0 && (
        <span
          key={wipe}
          aria-hidden="true"
          className={`scan-line ${ascii ? "" : "scan-line-up"}`}
          onAnimationEnd={() => setWipe(0)}
        />
      )}
      {interactive && ascii && ready && (
        <span className="sr-only">
          ASCII rendering of this photograph. Move the pointer over it, or press on touch, to reveal
          the original through a lens.
        </span>
      )}
      {interactive && failed && (
        <span
          role="status"
          className="absolute inset-x-0 bottom-0 bg-ink px-2 py-1 font-mono text-[10px] text-paper"
        >
          ASCII could not be drawn in this browser. Showing the photograph.
        </span>
      )}
    </div>
  );
}

function useSwipe(onStep: (d: number) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.4)
        onStep(dx < 0 ? 1 : -1);
    },
  };
}

/** Full-screen film viewer. One instance lives in the root layout and every entry point opens it. */
export function FilmViewer() {
  const { index, open, mode } = useViewer();
  const frames = FRAMES;
  const frame = frames[index] ?? frames[0];
  const swipe = useSwipe(stepFrame);
  if (!frame) return null;
  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? openViewer() : closeViewer())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-terminal" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[81] flex flex-col text-terminal-foreground outline-hidden"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") stepFrame(1);
            else if (e.key === "ArrowLeft") stepFrame(-1);
            else if (e.key === "Home") setFrame(0);
            else if (e.key === "End") setFrame(frames.length - 1);
          }}
        >
          <div className="flex items-center gap-3 border-b border-terminal-rule px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] sm:px-8">
            <button
              type="button"
              onClick={() => setFrame(0)}
              aria-label="Back to frame 01, the original"
              className="shrink-0 border border-terminal-rule p-0.5 hover:border-signal"
            >
              <img src={frames[0]?.src} alt="" className="size-6 object-cover" />
            </button>
            <Dialog.Title className="min-w-0 truncate">
              <span data-testid="viewer-counter">Frame {frameCount(index)}</span>{" "}
              <span className="hidden text-terminal-muted sm:inline">· {frame.caption}</span>
            </Dialog.Title>
            <ModeToggle dark className="ml-auto shrink-0" />
            <Dialog.Close className="flex shrink-0 items-center gap-2 text-terminal-muted hover:text-terminal-foreground">
              Close <span className="keycap hidden sm:inline-flex">Esc</span>
            </Dialog.Close>
          </div>
          <div
            className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-3 py-4 sm:px-20 sm:py-8"
            {...swipe}
          >
            <Crosshair className="absolute left-4 top-4 hidden text-terminal-muted sm:block" />
            <Crosshair className="absolute bottom-4 right-4 hidden text-terminal-muted sm:block" />
            <figure
              className="bg-card p-2.5 text-ink shadow-(--shadow-photo) sm:p-4"
              style={{ width: "min(100%, calc(100dvh - 17.5rem))" }}
            >
              <Print key={frame.id} frame={frame} mode={mode} priority />
              <figcaption className="flex items-baseline justify-between gap-3 pt-2.5 sm:pt-4">
                <span className="label-mono text-muted-foreground">
                  FR. {frameCount(index)} <span className="text-signal">▸</span> 1:1
                </span>
                <span className="font-display text-base font-semibold tracking-tight sm:text-2xl">
                  {frame.caption}
                </span>
              </figcaption>
            </figure>
            <button
              type="button"
              aria-label="Previous frame"
              onClick={() => stepFrame(-1)}
              className="absolute left-2 top-1/2 -translate-y-1/2 border border-terminal-rule bg-terminal p-3 hover:border-signal hover:text-signal sm:left-6"
            >
              <Arrow dir="left" className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Next frame"
              onClick={() => stepFrame(1)}
              className="absolute right-2 top-1/2 -translate-y-1/2 border border-terminal-rule bg-terminal p-3 hover:border-signal hover:text-signal sm:right-6"
            >
              <Arrow className="size-4" />
            </button>
          </div>
          <div
            className="flex justify-start gap-2 overflow-x-auto border-t border-terminal-rule px-4 py-3 sm:justify-center sm:px-8"
            role="tablist"
            aria-label="Contact sheet"
          >
            {frames.map((f, i) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Frame ${frameNo(i)}: ${f.caption}`}
                onClick={() => setFrame(i)}
                className={`shrink-0 border p-1 text-left ${i === index ? "border-signal" : "border-terminal-rule opacity-60 hover:opacity-100"}`}
              >
                <img
                  src={f.src}
                  alt=""
                  loading="lazy"
                  className="size-12 object-cover sm:size-16"
                />
                <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.12em] text-terminal-muted">
                  {frameNo(i)}
                </span>
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const SPRING = { type: "spring" as const, stiffness: 260, damping: 15 };

/** The hero instant-print stack: drag, flick or arrow through the five frames. */
export function HeroPhoto() {
  const frames = FRAMES;
  const n = frames.length;
  const { index, mode } = useViewer();
  const prefersReducedMotion = useReducedMotion();
  const reduce = useHydrated() && prefersReducedMotion;
  const wrap = useRef<HTMLDivElement>(null);
  const flying = useRef(false);
  const pointer = useRef("mouse");
  const [coarse, setCoarse] = useState(false);
  const [dir, setDir] = useState(1);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const lift = useMotionValue(0);
  const rotate = useTransform([x, lift], ([vx = 0, l = 0]: number[]) => -3.2 + vx / 22 + l);
  const opacity = useTransform(x, (v) => Math.max(0, 1 - Math.max(0, Math.abs(v) - 150) / 170));
  const tiltX = useSpring(0, { stiffness: 160, damping: 16 });
  const tiltY = useSpring(0, { stiffness: 160, damping: 16 });
  const frame = frames[index] ?? frames[0];
  const under = frames[wrapIndex(index + dir)];
  const swipe = useSwipe((d) => setFrame(index + d));

  useEffect(() => {
    const m = window.matchMedia("(pointer: coarse)");
    const on = () => setCoarse(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  useMotionValueEvent(x, "change", (v) => {
    if (flying.current) return;
    if (v > 10) setDir(-1);
    else if (v < -10) setDir(1);
  });

  /** d = 1 sends the top print off to the left and brings up the next frame; -1 goes back. */
  const fly = (d: number) => {
    if (flying.current) return;
    if (reduce) return setFrame(index + d);
    flying.current = true;
    setDir(d);
    const far = -d * Math.max(340, (wrap.current?.offsetWidth ?? 300) * 1.15);
    void animate(x, far, { duration: 0.22, ease: [0.3, 0, 0.8, 0.4] }).then(() => {
      flushSync(() => setFrame(index + d));
      x.jump(0);
      y.jump(10);
      lift.jump(5.6);
      void animate(y, 0, SPRING);
      void animate(lift, 0, SPRING);
      flying.current = false;
    });
  };

  if (!frame || !under) return null;
  return (
    <div
      ref={wrap}
      className="relative mx-auto w-full max-w-[min(100%,70vh)] select-none [perspective:1400px]"
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = wrap.current?.getBoundingClientRect();
        if (!r) return;
        tiltY.set(((e.clientX - r.left) / r.width - 0.5) * 8);
        tiltX.set(((e.clientY - r.top) / r.height - 0.5) * -6);
      }}
      onPointerLeave={() => {
        tiltX.set(0);
        tiltY.set(0);
      }}
    >
      <div className="relative">
        <Crosshair className="absolute -left-2 -top-3 text-ink/50 sm:-left-6 sm:-top-6" />
        <Crosshair className="absolute -bottom-6 -right-2 text-ink/50 sm:-bottom-10 sm:-right-8" />
        <div
          aria-hidden="true"
          className="absolute inset-0 translate-x-4 translate-y-5 rotate-[4.6deg] border border-rule bg-paper-deep sm:translate-x-7 sm:translate-y-8"
        />
        <div
          aria-hidden="true"
          data-testid="under-print"
          data-frame={under.id}
          className="absolute inset-0 translate-x-2 translate-y-2.5 rotate-[2.4deg] border border-rule bg-card p-2.5 sm:translate-x-4 sm:translate-y-5 sm:p-4"
        >
          <Print
            key={under.id}
            frame={{ ...under, alt: "" }}
            mode={mode}
            interactive={false}
            priority
          />
        </div>
        <motion.div
          role="group"
          tabIndex={0}
          data-testid="hero-print"
          data-frame={frame.id}
          aria-roledescription="photograph"
          aria-label={`Frame ${frameNo(index)} of ${frameNo(n - 1)}: ${frame.caption}. Left and right arrows flick through the stack. Enter opens the film viewer.`}
          className="relative cursor-grab touch-pan-y bg-card p-2.5 pb-0 shadow-(--shadow-photo) outline-offset-4 active:cursor-grabbing sm:p-4 sm:pb-0"
          style={{ x, y, rotate, opacity, rotateX: tiltX, rotateY: tiltY }}
          drag={reduce ? false : coarse ? "x" : true}
          dragMomentum={false}
          whileDrag={{ scale: 1.03 }}
          onPointerDownCapture={(e) => {
            pointer.current = e.pointerType;
          }}
          {...(reduce ? swipe : {})}
          onDragEnd={(_, info) => {
            void animate(y, 0, SPRING);
            if (Math.abs(info.offset.x) > 90 || Math.abs(info.velocity.x) > 520)
              fly(info.offset.x < 0 ? 1 : -1);
            else void animate(x, 0, SPRING);
          }}
          onTap={() => {
            if (mode === "ascii" && pointer.current !== "mouse") return;
            if (Math.abs(x.get()) < 6) openViewer();
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openViewer();
            } else if (e.key === "ArrowRight") fly(1);
            else if (e.key === "ArrowLeft") fly(-1);
          }}
        >
          <Print key={frame.id} frame={frame} mode={mode} priority />
          <div className="flex items-center justify-between gap-2 py-2 sm:py-4">
            <span
              className="label-mono whitespace-nowrap text-muted-foreground"
              data-testid="hero-counter"
            >
              <span className="hidden sm:inline">FR. </span>
              {frameCount(index)} <span className="text-signal">▸</span>
            </span>
            <span className="whitespace-nowrap font-display text-xs font-semibold tracking-tight sm:text-lg">
              {frame.caption}
            </span>
          </div>
        </motion.div>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2 sm:mt-12">
        <ModeToggle />
        <button
          type="button"
          onClick={() => openViewer()}
          className="border border-ink px-2 py-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] hover:bg-ink hover:text-paper sm:px-2.5 sm:text-[11px]"
        >
          Gallery
        </button>
        <span className="label-mono hidden text-muted-foreground xl:inline">
          Drag or flick the print
        </span>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            aria-label="Previous frame"
            onClick={() => fly(-1)}
            className="btn-line !p-2"
          >
            <Arrow dir="left" />
          </button>
          <button
            type="button"
            aria-label="Next frame"
            onClick={() => fly(1)}
            className="btn-line !p-2"
          >
            <Arrow />
          </button>
        </div>
      </div>
    </div>
  );
}
