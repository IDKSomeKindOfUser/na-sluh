import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

type Lab = [number, number, number];
type CoverFact = { width: number; height: number; color: string };

const COVERS_DIR = "public/covers";
const OUTPUT_FILE = "data/covers.json";

function srgbToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const channel = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(channel * 255)));
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const red = srgbToLinear(r);
  const green = srgbToLinear(g);
  const blue = srgbToLinear(b);
  let x = (0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047;
  let y = 0.2126729 * red + 0.7151522 * green + 0.072175 * blue;
  let z = (0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x);
  y = f(y);
  z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function labToRgb(lab: Lab): [number, number, number] {
  const [l, a, b] = lab;
  const fy = (l + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const x = inv(fx) * 0.95047;
  const y = inv(fy);
  const z = inv(fz) * 1.08883;
  const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const g = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  const b2 = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return [linearToSrgb(clamp(r)), linearToSrgb(clamp(g)), linearToSrgb(clamp(b2))];
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function ciede2000(first: Lab, second: Lab): number {
  const [l1, a1, b1] = first;
  const [l2, a2, b2] = second;
  const rad = Math.PI / 180;
  const c1 = Math.hypot(a1, b1);
  const c2 = Math.hypot(a2, b2);
  const cBar = (c1 + c2) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const a1p = (1 + g) * a1;
  const a2p = (1 + g) * a2;
  const c1p = Math.hypot(a1p, b1);
  const c2p = Math.hypot(a2p, b2);
  const hue = (ap: number, bp: number) => {
    if (ap === 0 && bp === 0) return 0;
    const value = Math.atan2(bp, ap) / rad;
    return value >= 0 ? value : value + 360;
  };
  const h1p = hue(a1p, b1);
  const h2p = hue(a2p, b2);
  const dLp = l2 - l1;
  const dCp = c2p - c1p;
  let dhp = h2p - h1p;
  if (c1p * c2p === 0) dhp = 0;
  else if (dhp > 180) dhp -= 360;
  else if (dhp < -180) dhp += 360;
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin((dhp * rad) / 2);
  const lBarP = (l1 + l2) / 2;
  const cBarP = (c1p + c2p) / 2;
  let hBarP = h1p + h2p;
  if (c1p * c2p === 0) hBarP = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hBarP = (h1p + h2p) / 2;
  else if (h1p + h2p < 360) hBarP = (h1p + h2p + 360) / 2;
  else hBarP = (h1p + h2p - 360) / 2;
  const t =
    1 -
    0.17 * Math.cos((hBarP - 30) * rad) +
    0.24 * Math.cos(2 * hBarP * rad) +
    0.32 * Math.cos((3 * hBarP + 6) * rad) -
    0.2 * Math.cos((4 * hBarP - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hBarP - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cBarP ** 7 / (cBarP ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lBarP - 50) ** 2) / Math.sqrt(20 + (lBarP - 50) ** 2);
  const sc = 1 + 0.045 * cBarP;
  const sh = 1 + 0.015 * cBarP * t;
  const rt = -Math.sin(2 * dTheta * rad) * rc;
  return Math.sqrt(
    (dLp / sl) ** 2 + (dCp / sc) ** 2 + (dHp / sh) ** 2 + rt * (dCp / sc) * (dHp / sh),
  );
}

const GROUPS = 5;
const CHROMA_FLOOR = 0.05;
const CHROMA_SCALE = 50;

function distanceSq(first: Lab, second: Lab): number {
  return (first[0] - second[0]) ** 2 + (first[1] - second[1]) ** 2 + (first[2] - second[2]) ** 2;
}

// Детерминированный k-means в Lab: старт с самого насыщенного пикселя, k-means++ с фиксированным зерном.
function cluster(points: Lab[]): Lab[][] {
  let seed = 123456789;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let start = 0;
  let maxChroma = -1;
  for (let i = 0; i < points.length; i++) {
    const point = points[i] as Lab;
    const chroma = Math.hypot(point[1], point[2]);
    if (chroma > maxChroma) {
      maxChroma = chroma;
      start = i;
    }
  }
  const centers: Lab[] = [points[start] as Lab];
  while (centers.length < GROUPS) {
    const weights = points.map((point) => {
      let best = Number.POSITIVE_INFINITY;
      for (const center of centers) best = Math.min(best, distanceSq(point, center));
      return best;
    });
    const total = weights.reduce((sum, value) => sum + value, 0);
    if (total === 0) break;
    let target = random() * total;
    let index = 0;
    for (let i = 0; i < weights.length; i++) {
      target -= weights[i] as number;
      if (target <= 0) {
        index = i;
        break;
      }
    }
    centers.push(points[index] as Lab);
  }

  const assignment = new Int32Array(points.length);
  for (let iteration = 0; iteration < 15; iteration++) {
    let changed = false;
    for (let i = 0; i < points.length; i++) {
      const point = points[i] as Lab;
      let best = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let j = 0; j < centers.length; j++) {
        const distance = distanceSq(point, centers[j] as Lab);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = j;
        }
      }
      if (assignment[i] !== best) {
        assignment[i] = best;
        changed = true;
      }
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < points.length; i++) {
      const sum = sums[assignment[i] as number] as number[];
      const point = points[i] as Lab;
      sum[0] = (sum[0] as number) + point[0];
      sum[1] = (sum[1] as number) + point[1];
      sum[2] = (sum[2] as number) + point[2];
      sum[3] = (sum[3] as number) + 1;
    }
    for (let j = 0; j < centers.length; j++) {
      const sum = sums[j] as number[];
      const count = sum[3] as number;
      if (count > 0) {
        centers[j] = [
          (sum[0] as number) / count,
          (sum[1] as number) / count,
          (sum[2] as number) / count,
        ];
      }
    }
    if (!changed && iteration > 0) break;
  }

  const groups: Lab[][] = centers.map(() => []);
  for (let i = 0; i < points.length; i++) {
    groups[assignment[i] as number]?.push(points[i] as Lab);
  }
  return groups.filter((group) => group.length > 0);
}

// Сила группы: размер с надбавкой за насыщенность, поэтому яркий цвет побеждает серый, чёрный или белый.
function groupWeight(point: Lab): number {
  const chroma = Math.hypot(point[1], point[2]);
  return CHROMA_FLOOR + chroma / CHROMA_SCALE;
}

export function dominantColor(points: Lab[]): string {
  const groups = cluster(points);
  let strongest = groups[0] as Lab[];
  let strongestScore = -1;
  for (const group of groups) {
    let score = 0;
    for (const point of group) score += groupWeight(point);
    if (score > strongestScore) {
      strongestScore = score;
      strongest = group;
    }
  }
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  for (const point of strongest) {
    sumL += point[0];
    sumA += point[1];
    sumB += point[2];
  }
  const count = strongest.length;
  return rgbToHex(labToRgb([sumL / count, sumA / count, sumB / count]));
}

async function coverColor(file: string): Promise<string> {
  const raw = await sharp(file)
    .flatten({ background: "#ffffff" })
    .resize(64, 64, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const points: Lab[] = [];
  for (let i = 0; i < raw.length; i += 3) {
    points.push(rgbToLab(raw[i] ?? 0, raw[i + 1] ?? 0, raw[i + 2] ?? 0));
  }
  return dominantColor(points);
}

async function readExisting(): Promise<Record<string, CoverFact>> {
  try {
    const text = await readFile(OUTPUT_FILE, "utf8");
    return JSON.parse(text) as Record<string, CoverFact>;
  } catch {
    return {};
  }
}

async function main() {
  const existing = await readExisting();
  const names = (await readdir(COVERS_DIR))
    .filter((file) => file.toLowerCase().endsWith(".webp"))
    .map((file) => file.slice(0, -".webp".length))
    .sort((first, second) => (first < second ? -1 : first > second ? 1 : 0));

  const result: Record<string, CoverFact> = {};
  for (const name of names) {
    const file = path.join(COVERS_DIR, `${name}.webp`);
    const metadata = await sharp(file).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    const previous = existing[name];
    const keep =
      previous && /^#[0-9a-fA-F]{6}$/.test(previous.color) ? previous.color.toLowerCase() : null;
    const color = keep ?? (await coverColor(file));
    result[name] = { width, height, color };
  }

  // Собираем текст вручную: JSON.stringify выносит числовые ключи вперёд и ломает порядок по имени.
  const entries = names.map((name) => {
    const fact = result[name] as CoverFact;
    return [
      `  ${JSON.stringify(name)}: {`,
      `    "width": ${fact.width},`,
      `    "height": ${fact.height},`,
      `    "color": ${JSON.stringify(fact.color)}`,
      "  }",
    ].join("\n");
  });
  await writeFile(OUTPUT_FILE, `{\n${entries.join(",\n")}\n}\n`, "utf8");
  console.log(`Wrote ${names.length} covers to ${OUTPUT_FILE}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
