import { contrastRatio, normalizeHex } from './themes';

const toRgb = (hex: string) => {
  const n = parseInt((normalizeHex(hex) || '#0F2547').slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (rgb: number[]) =>
  '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Darkens a colour until white text on it passes WCAG AA. */
export function fixContrast(hex: string): string {
  let out = toHex(toRgb(hex));
  for (let i = 0; i < 30 && contrastRatio(out, '#FFFFFF') < 4.5; i++) out = toHex(toRgb(out).map((v) => v * 0.92));
  return out;
}

/** Accent suggestions, most readable against the primary first. */
export function accentIdeas(primary: string): string[] {
  const [r, g, b] = toRgb(primary);
  const gold = ['#C9A24B', '#E38B29', '#F2C14E', '#7FD1AE', '#8EC5FF', '#F4A6A6'];
  const complement = toHex([255 - r, 255 - g, 255 - b].map((v) => v * 0.5 + 128));
  return [...gold, complement].sort((x, y) => contrastRatio(y, primary) - contrastRatio(x, primary)).slice(0, 5);
}

/** Pulls up to four distinct, non-white colours out of a logo image. */
export async function logoColours(file: File): Promise<string[]> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;
  const buckets = new Map<string, { n: number; sum: number[] }>();
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    if (data[i + 3] < 200 || Math.min(...rgb) > 225) continue;
    const key = rgb.map((v) => v >> 5).join('-');
    const b = buckets.get(key) || { n: 0, sum: [0, 0, 0] };
    b.n++;
    rgb.forEach((v, j) => (b.sum[j] += v));
    buckets.set(key, b);
  }
  const picked: number[][] = [];
  for (const b of [...buckets.values()].sort((x, y) => y.n - x.n)) {
    const c = b.sum.map((v) => v / b.n);
    if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 70)) picked.push(c);
    if (picked.length === 4) break;
  }
  return picked.map(toHex);
}
