// Picks a payment method's colour from its logo, and turns a colour into the tones the cards use.
// shortcut: methodTones is copied in apps/billing/src/app/lib/methodTones.ts; the two apps share no package, keep them in step.

type Rgb = [number, number, number];

const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function fromHex(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(fromHex(a)), luminance(fromHex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The logo's most prominent colour from RGBA pixel data, or null when it has none (blank or all white).
 * Transparent and near-white pixels are the background, so they're skipped; saturated pixels count extra so a
 * coloured mark wins over grey or black lettering of similar area.
 */
export function dominantColor(data: Uint8ClampedArray): string | null {
  const buckets = new Map<number, { weight: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (min > 235) continue;
    const weight = 1 + (max === 0 ? 0 : (max - min) / max) * 3;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { weight: 0, r: 0, g: 0, b: 0 };
    bucket.weight += weight;
    bucket.r += r * weight;
    bucket.g += g * weight;
    bucket.b += b * weight;
    buckets.set(key, bucket);
  }
  let best: { weight: number; r: number; g: number; b: number } | null = null;
  for (const bucket of buckets.values()) if (!best || bucket.weight > best.weight) best = bucket;
  return best ? toHex([best.r / best.weight, best.g / best.weight, best.b / best.weight]) : null;
}

/** Reads the logo file in the browser (no upload round trip, so no cross-origin canvas limits). */
export async function logoColorFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    return dominantColor(ctx.getImageData(0, 0, size, size).data);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A light tint for backgrounds, a soft border, and a text colour dark enough to read on the tint (4.5:1). */
export function methodTones(hex: string): { bg: string; border: string; fg: string } {
  const color = fromHex(hex);
  const mix = (amount: number): Rgb => color.map((v) => v * amount + 255 * (1 - amount)) as Rgb;
  const bg = toHex(mix(0.14));
  const border = toHex(mix(0.4));
  let fg = color;
  for (let i = 0; i < 24 && contrast(toHex(fg), bg) < 4.5; i += 1) fg = fg.map((v) => v * 0.88) as Rgb;
  return { bg, border, fg: toHex(fg) };
}
