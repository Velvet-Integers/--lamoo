export type Frame = {
  id: string;
  src: string;
  caption: string;
  role: string;
  alt: string;
  width: number;
  height: number;
};

/**
 * The contact sheet. One entry per real still, in sequence; the hero stack, the Gallery page,
 * the film viewer, the scroll story and the terminal all read this list.
 */
export const FRAMES: Frame[] = [
  {
    id: "the-question",
    src: "/frames/question-cow.webp",
    caption: "The question",
    role: "question",
    alt: "A felted black cow with wide eyes looks at a small laptop while three felt question marks float above its head, on a sage green backdrop.",
    width: 1024,
    height: 1024,
  },
  {
    id: "the-clue",
    src: "/frames/cow-observe.webp",
    caption: "The clue",
    role: "observe",
    alt: "The felted cow peers through a black magnifying glass at a tiny red cube on a yellow table.",
    width: 1254,
    height: 1254,
  },
  {
    id: "the-build",
    src: "/frames/cow-wire.webp",
    caption: "The build",
    role: "build",
    alt: "At night under a desk lamp, the felted cow with a pencil behind its ear wires an orange coiled cable into an old computer whose green screen shows a question mark.",
    width: 1254,
    height: 1254,
  },
  {
    id: "the-test",
    src: "/frames/cow-test.webp",
    caption: "The test",
    role: "test",
    alt: "The felted cow in clear safety goggles presses a big red button while a small circuit smokes beside it, on an orange backdrop.",
    width: 1254,
    height: 1254,
  },
  {
    id: "the-release",
    src: "/frames/cow-field.webp",
    caption: "The release",
    role: "release",
    alt: "The felted cow with a canvas satchel stands in grass under a blue sky, arm raised after throwing a red paper plane.",
    width: 1254,
    height: 1254,
  },
];

export const frameNo = (i: number) => String(i + 1).padStart(2, "0");
export const frameCount = (i: number) => `${frameNo(i)} / ${frameNo(FRAMES.length - 1)}`;
export const wrapIndex = (i: number, n = FRAMES.length) => ((i % n) + n) % n;
export const frameByRole = (role: string) =>
  Math.max(
    0,
    FRAMES.findIndex((f) => f.role === role),
  );
