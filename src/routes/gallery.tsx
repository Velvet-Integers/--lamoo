import { createFileRoute } from "@tanstack/react-router";
import { ModeToggle, Print } from "@/components/lab/Photo";
import { Crosshair, Label, Mark } from "@/components/lab/Wordmark";
import { FRAMES, frameNo } from "@/lib/lab/gallery";
import { openViewer, useViewer } from "@/lib/lab/viewer";

export const Route = createFileRoute("/gallery")({
  head: () => ({
    meta: [
      { title: "Gallery · ???" },
      {
        name: "description",
        content: "The ??? contact sheet: five stop-motion stills of the question cow.",
      },
      { property: "og:title", content: "Gallery · ???" },
      {
        property: "og:description",
        content: "The ??? contact sheet: five stop-motion stills of the question cow.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Gallery,
});

function Gallery() {
  const { mode } = useViewer();
  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-10 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mark />
        <Label>Contact sheet</Label>
        <Label className="ml-auto text-muted-foreground">
          {FRAMES.length} frames · 1:1 · felt, wire, daylight
        </Label>
      </div>
      <h1 className="display-type mt-6 text-[18vw] sm:text-[12vw] lg:text-[9rem]">Gallery</h1>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-[48ch] text-lg text-ink/80">
          Five stills, in order. Select a frame to open the film viewer. Arrow keys move between
          frames and Escape closes it.
        </p>
        <ModeToggle />
      </div>

      <ul className="mt-12 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-6">
        {FRAMES.map((f, i) => (
          <li key={f.id} className={`relative ${i < 2 ? "lg:col-span-3" : "lg:col-span-2"}`}>
            <Crosshair className="absolute -left-3 -top-3 text-ink/40" />
            <Crosshair className="absolute -right-3 -top-3 text-ink/40" />
            <button
              type="button"
              onClick={() => openViewer(i)}
              aria-label={`Open frame ${frameNo(i)}: ${f.caption}`}
              className="group block w-full border border-ink bg-card p-3 text-left shadow-(--shadow-sheet) transition-transform hover:-translate-y-1 hover:-rotate-1 sm:p-4"
            >
              <Print frame={f} mode={mode} priority={i < 2} />
              <span className="mt-3 flex items-baseline justify-between gap-3">
                <span className="label-mono text-muted-foreground">
                  FR. {frameNo(i)} <span className="text-signal">▸</span>
                </span>
                <span className="text-lg font-semibold tracking-tight">{f.caption}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
