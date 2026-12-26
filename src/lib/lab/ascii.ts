/** Real ASCII transformation of a photograph: luminance sampled per cell, drawn as phosphor text. */
export const ASCII_SIZE = 1008;
const COLS = 112;
const ROWS = 72;
const GLYPHS = " .':;-+=!x*?%8#@";

export type Create = (w: number, h: number) => HTMLCanvasElement;
export const createCanvas: Create = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** Picks the glyph index and ink for one sampled pixel. Pure, so it can be tested. */
export function cell(
  r: number,
  g: number,
  b: number,
  x: number,
  y: number,
  gamma: number,
): { glyph: string; color: string; alpha: number } {
  const l = Math.pow(Math.max(0, (0.2126 * r + 0.7152 * g + 0.0722 * b - 10) / 245), gamma);
  const d = Math.round((((x * 11 + y * 17) % 13) - 6) * 0.1);
  const k = Math.max(0, Math.min(GLYPHS.length - 1, Math.round(l * (GLYPHS.length - 1)) + d));
  const color =
    r - g > 48 && r - b > 56 ? "#ff8350" : l > 0.79 ? "#fff6d9" : l > 0.41 ? "#b7d69e" : "#779176";
  return { glyph: GLYPHS[k] ?? " ", color, alpha: 0.32 + 0.68 * Math.min(1, l * 1.32) };
}

export function gammaFor(pixels: Uint8ClampedArray | number[], cells = COLS * ROWS): number {
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4)
    total += ((pixels[i] ?? 0) + (pixels[i + 1] ?? 0) * 2 + (pixels[i + 2] ?? 0)) / 1020;
  return Math.min(1, Math.max(0.52, (total * 2.25) / cells));
}

/** Renders the character plate for one image. Returns null when the canvas cannot be read. */
export function phosphor(
  img: CanvasImageSource,
  create: Create = createCanvas,
): HTMLCanvasElement | null {
  try {
    const W = ASCII_SIZE;
    const w = W / COLS;
    const h = W / ROWS;
    const sample = create(COLS, ROWS);
    const s = sample.getContext("2d", { willReadFrequently: true });
    const canvas = create(W, W);
    const g = canvas.getContext("2d");
    if (!s || !g) return null;
    s.imageSmoothingEnabled = true;
    s.imageSmoothingQuality = "high";
    s.drawImage(img, 0, 0, COLS, ROWS);
    const pixels = s.getImageData(0, 0, COLS, ROWS).data;
    g.fillStyle = "#0b1613";
    g.fillRect(0, 0, W, W);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = 'bold 15px "IBM Plex Mono","DejaVu Sans Mono",ui-monospace,monospace';
    const gamma = gammaFor(pixels);
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        const i = (y * COLS + x) * 4;
        const c = cell(pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0, x, y, gamma);
        if (c.glyph === " ") continue;
        g.fillStyle = c.color;
        g.globalAlpha = c.alpha;
        g.fillText(c.glyph, (x + 0.5) * w, (y + 0.55) * h);
      }
    g.globalAlpha = 0.12;
    g.fillStyle = "#090f0a";
    for (let i = 0; i < W; i += 4) g.fillRect(0, i, W, 1);
    g.globalAlpha = 1;
    return canvas;
  } catch {
    return null;
  }
}

/** Draws the plate, then a soft-edged lens of the colour original at the pointer (u, v in 0..1). */
export function focusPhoto(
  output: HTMLCanvasElement,
  art: HTMLCanvasElement,
  img: CanvasImageSource,
  u: number | null,
  v: number | null,
): void {
  const g = output.getContext("2d");
  if (!g) return;
  const W = output.width;
  g.drawImage(art, 0, 0, W, W);
  if (u == null || v == null) return;
  const x = u * W;
  const y = v * W;
  const R = 0.188 * W;
  g.save();
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.clip();
  g.translate(x, y);
  g.scale(1.13, 1.13);
  g.drawImage(img, -x, -y, W, W);
  g.restore();
  const feather = g.createRadialGradient(x, y, R * 0.84, x, y, R);
  feather.addColorStop(0, "rgba(0,0,0,0)");
  feather.addColorStop(1, "rgba(0,0,0,.48)");
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.fillStyle = feather;
  g.fill();
  g.lineWidth = W / 600;
  g.strokeStyle = "#fff9d6";
  g.stroke();
  g.save();
  g.globalAlpha = 0.22;
  g.fillStyle = "#fff9d6";
  g.fillRect(x - R * 0.92, y - W / 1200, R * 1.84, W / 600);
  g.restore();
  g.save();
  g.translate(x, y);
  g.lineWidth = W / 340;
  g.strokeStyle = "#ff6131";
  for (let k = 0; k < 4; k++) {
    g.rotate(Math.PI / 2);
    g.beginPath();
    g.moveTo(R - 10, 0);
    g.lineTo(R + 15, 0);
    g.stroke();
  }
  g.restore();
}

export type Plate = { img: HTMLImageElement; art: HTMLCanvasElement };
const cache = new Map<string, Promise<Plate | null>>();

/** Loads an image once and caches its character plate. Resolves null if it cannot be made. */
export function loadPlate(src: string): Promise<Plate | null> {
  let hit = cache.get(src);
  if (!hit) {
    hit = (async () => {
      try {
        const img = new Image();
        img.decoding = "async";
        img.src = src;
        await img.decode();
        await document.fonts?.load('600 15px "IBM Plex Mono"').catch(() => undefined);
        const art = phosphor(img);
        return art ? { img, art } : null;
      } catch {
        return null;
      }
    })();
    cache.set(src, hit);
  }
  return hit;
}
