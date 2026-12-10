// A payment method's colour (picked from its logo in the admin app) as the tones its card uses.
// shortcut: copied from apps/admin/src/app/lib/logoColor.ts (methodTones); the two apps share no package, keep them in step.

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

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(fromHex(a)), luminance(fromHex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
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
