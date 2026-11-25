import { GRADIENT_STOPS, THEMES } from '@/domain/constants';
import { editionOf } from '@/domain/schedule';
import type { CardEdition, CardPattern, TaskCard } from '@/domain/schemas';

const SIZE = 320;
const TAU = Math.PI * 2;

const materials = new Map<CardPattern, Float32Array>();
const reliefImages = new Map<string, string>();
const decorativeCache = new Map<string, string>();

function pressedPlate(pattern: CardPattern): string {
  const heights = new Float32Array(SIZE * SIZE);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const pixels = ctx.createImageData(SIZE, SIZE);
  const groove = (distance: number, width: number) => Math.exp(-((distance / width) ** 2));

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const xx = (x - SIZE / 2) / 138;
      const yy = (y - SIZE / 2) / 138;
      const r = Math.hypot(xx, yy);
      const a = Math.atan2(yy, xx);
      if (r > 1.04) continue;
      const well = 1 / (1 + Math.exp(85 * (r - 0.94)));
      const height = -3.3 * well - 4.3 * groove(r - 0.99, 0.014) - 2.3 * groove(r - 0.82, 0.014);
      let motif: number;
      if (pattern === 'orbit') {
        const ellipse = Math.hypot((xx + 0.34 * yy) * 1.06, (yy - 0.34 * xx) * 1.45);
        motif = groove(ellipse - 0.53, 0.05) + 0.65 * groove(ellipse - 0.32, 0.035);
      } else if (pattern === 'terrain') {
        const fanRadius = Math.hypot(xx, yy - 0.28);
        const angle = Math.atan2(xx, 0.28 - yy);
        const fan = Math.max(0, Math.min(1, (1.12 - Math.abs(angle)) * 20, (0.8 - fanRadius) * 35, fanRadius * 12));
        motif = fan * (0.45 + 0.55 * Math.cos(14 * angle)) + 0.8 * groove(fanRadius - 0.78, 0.035) * fan;
      } else {
        motif = groove(r - (0.39 + 0.17 * Math.cos(8 * a)), 0.045) + 0.8 * groove(r - 0.14, 0.03);
      }
      heights[y * SIZE + x] = height - 3.5 * motif;
    }
  }

  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x;
      const hRight = heights[i + 1] ?? 0;
      const hLeft = heights[i - 1] ?? 0;
      const hDown = heights[i + SIZE] ?? 0;
      const hUp = heights[i - SIZE] ?? 0;
      const hCur = heights[i] ?? 0;
      const slope = (hRight - hLeft) * 0.42 + (hDown - hUp) * 0.54;
      const bright = slope > 0;
      pixels.data.set(
        [
          bright ? 255 : 6,
          bright ? 246 : 15,
          bright ? 220 : 19,
          255 * Math.min(0.9, Math.abs(slope) * 0.78 + (bright ? 0 : -hCur * 0.032)),
        ],
        4 * i,
      );
    }
  }

  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

function surfacePoint(pattern: CardPattern, u: number, v: number): [number, number, number] {
  const a = u * TAU;
  const b = v * TAU;
  let x: number;
  let y: number;
  let z: number;

  if (pattern === 'orbit') {
    const tube = 0.27 + 0.016 * Math.cos(36 * a + b);
    x = (0.66 + tube * Math.cos(b)) * Math.cos(a);
    y = (0.66 + tube * Math.cos(b)) * Math.sin(a);
    z = tube * Math.sin(b);
  } else if (pattern === 'terrain') {
    const angle = (u - 0.5) * 2.7;
    const r = 0.16 + 0.96 * v;
    x = 0.88 * r * Math.sin(angle);
    y = r * Math.cos(angle) - 0.48;
    z = 0.135 * r * Math.cos(24 * angle) + 0.18 * r * r;
  } else {
    const latitude = (v - 0.5) * Math.PI;
    const s = Math.sin(latitude);
    const c = Math.cos(latitude);
    const r = c * (0.8 + 0.17 * Math.cos(14 * a + latitude * 1.3));
    x = r * Math.cos(a);
    y = r * Math.sin(a);
    z = s * 0.56;
  }

  const tilt = pattern === 'terrain' ? -0.44 : pattern === 'orbit' ? -0.92 : -0.86;
  const yy = y * Math.cos(tilt) - z * Math.sin(tilt);
  const zz = y * Math.sin(tilt) + z * Math.cos(tilt);
  const turn = -0.53;
  return [x * Math.cos(turn) - yy * Math.sin(turn), x * Math.sin(turn) + yy * Math.cos(turn), zz];
}

type Vertex = [number, number, number, number];

function renderMaterial(pattern: CardPattern): Float32Array {
  const cached = materials.get(pattern);
  if (cached) return cached;

  const depth = new Float32Array(SIZE * SIZE).fill(-Infinity);
  const light = new Float32Array(SIZE * SIZE);
  const steps = 180;
  const rings = 80;
  const rows: Vertex[][] = [];

  for (let j = 0; j <= rings; j++) {
    const row: Vertex[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const v = j / rings;
      const p = surfacePoint(pattern, u, v);
      const du = surfacePoint(pattern, u + 0.0002, v);
      const dv = surfacePoint(pattern, u, v + 0.0002);
      const ax = du[0] - p[0];
      const ay = du[1] - p[1];
      const az = du[2] - p[2];
      const bx = dv[0] - p[0];
      const by = dv[1] - p[1];
      const bz = dv[2] - p[2];
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const diffuse = Math.max(0, -0.47 * nx + 0.63 * ny + 0.62 * nz);
      const shine = Math.pow(Math.max(0, -0.265 * nx + 0.355 * ny + 0.896 * nz), 30);
      row.push([160 + p[0] * 143, 160 - p[1] * 143, p[2], 0.53 + 0.54 * diffuse + 0.17 * shine]);
    }
    rows.push(row);
  }

  function triangle(a: Vertex, b: Vertex, c: Vertex): void {
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 0.00001) return;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(SIZE - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(SIZE - 1, Math.ceil(Math.max(a[1], b[1], c[1])));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const w = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
        const t = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
        const h = 1 - w - t;
        if (w < 0 || t < 0 || h < 0) continue;
        const z = a[2] * w + b[2] * t + c[2] * h;
        const index = y * SIZE + x;
        if (z > (depth[index] ?? -Infinity)) {
          depth[index] = z;
          light[index] = a[3] * w + b[3] * t + c[3] * h;
        }
      }
    }
  }

  for (let j = 0; j < rings; j++) {
    const curRow = rows[j];
    const nextRow = rows[j + 1];
    if (!curRow || !nextRow) continue;
    for (let i = 0; i < steps; i++) {
      const a = curRow[i];
      const b = curRow[i + 1];
      const d = nextRow[i];
      const c = nextRow[i + 1];
      if (!a || !b || !c || !d) continue;
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }

  materials.set(pattern, light);
  return light;
}

export function printingPlate(pattern: CardPattern, tint: string, finished: boolean): string {
  if (typeof document === 'undefined') return '';
  const key = finished ? `${pattern}/pressed` : `${pattern}/${tint}`;
  const cached = reliefImages.get(key);
  if (cached) return cached;

  if (finished) {
    const url = pressedPlate(pattern);
    reliefImages.set(key, url);
    return url;
  }

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const pixels = ctx.createImageData(SIZE, SIZE);
  const channels = [1, 3, 5].map((idx) => parseInt(tint.slice(idx, idx + 2), 16));
  const light = renderMaterial(pattern);

  light.forEach((v, i) => {
    if (!v) return;
    for (let c = 0; c < 3; c++) {
      const ch = channels[c] ?? 0;
      pixels.data[4 * i + c] = Math.min(255, ch * v + Math.max(0, v - 1) * 55);
    }
    pixels.data[4 * i + 3] = 255;
  });

  ctx.putImageData(pixels, 0, 0);
  const url = canvas.toDataURL();
  reliefImages.set(key, url);
  return url;
}

function drawGilt(ctx: CanvasRenderingContext2D, pattern: CardPattern): void {
  const gold = ctx.createLinearGradient(-110, -90, 125, 88);
  const stops: Array<[number, string]> = [
    [0, '#8d6935'],
    [0.21, '#f3d798'],
    [0.32, '#fff2c5'],
    [0.47, '#a78743'],
    [0.63, '#e1b85f'],
    [0.77, '#fff4c4'],
    [1, '#ad7d38'],
  ];
  for (const [stop, color] of stops) gold.addColorStop(stop, color);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1.18;

  for (let line = 0; line < 34; line++) {
    const phase = line / 33;
    ctx.beginPath();
    for (let step = 0; step <= 400; step++) {
      const a = (step * TAU) / 400;
      let r: number;
      if (pattern === 'bloom') r = 49 + phase * 55 + (14 + phase * 6) * Math.cos(9 * a + phase * 1.8);
      else if (pattern === 'terrain')
        r = 56 + phase * 53 + 14 * Math.sin(3 * a + 3 * phase) + 5 * Math.sin(5 * a - phase);
      else r = 81 + 22 * Math.cos(2 * a + phase * TAU) + 14 * Math.cos(3 * a - phase * TAU);
      const x = r * Math.cos(a);
      const y = 0.94 * r * Math.sin(a);
      if (step) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function drawGlass(ctx: CanvasRenderingContext2D, pattern: CardPattern): void {
  ctx.rotate(-0.46);
  for (let layer = 0; layer < 3; layer++) {
    ctx.save();
    ctx.translate((layer - 1) * 7, (layer - 1) * 22);
    ctx.beginPath();
    for (let step = 0; step <= 300; step++) {
      const a = (step * TAU) / 300;
      const r =
        pattern === 'terrain'
          ? 87 + 11 * Math.cos(3 * a + 0.5)
          : pattern === 'bloom'
            ? 84 + 10 * Math.cos(7 * a)
            : 93;
      const x = r * 1.19 * Math.cos(a);
      const y = r * 0.61 * Math.sin(a);
      if (step) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    const pane = ctx.createLinearGradient(-69, -54, 66, 65);
    const paneStops: Array<[number, string]> = [
      [0, '#fffffff5'],
      [0.18, '#d3faff82'],
      [0.43, '#f1ffff48'],
      [0.55, '#a5ceeb4d'],
      [0.8, '#b4e2db94'],
      [1, '#759db6ae'],
    ];
    for (const [stop, color] of paneStops) pane.addColorStop(stop, color);
    ctx.fillStyle = pane;
    ctx.shadowColor = '#486b882e';
    ctx.shadowOffsetY = 4;
    ctx.shadowBlur = 6;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    const rim = ctx.createLinearGradient(-58, -67, 60, 65);
    const rimStops: Array<[number, string]> = [
      [0, '#fff'],
      [0.32, '#eaffff'],
      [0.48, '#9ebacb'],
      [0.64, '#c3eaf1'],
      [0.86, '#fff'],
      [1, '#8aafc6'],
    ];
    for (const [stop, color] of rimStops) rim.addColorStop(stop, color);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();
  }
}

export function decorativePlate(edition: 'gilt' | 'glass', pattern: CardPattern): string {
  if (typeof document === 'undefined') return '';
  const key = `${edition}/${pattern}`;
  const cached = decorativeCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.translate(192, 192);
  ctx.scale(1.42, 1.42);
  if (edition === 'gilt') drawGilt(ctx, pattern);
  else drawGlass(ctx, pattern);
  const url = canvas.toDataURL();
  decorativeCache.set(key, url);
  return url;
}

export interface CardPaint {
  bg: string;
  ink: string;
  stroke: string;
  dark: string;
  foil: string;
  light: string;
  art: string;
  edition: CardEdition;
  stops: (typeof GRADIENT_STOPS)[TaskCard['look']['theme']];
}

export function computeCardPaint(card: Pick<TaskCard, 'look' | 'completed'>): CardPaint {
  const palette = THEMES[card.look.theme];
  const stops = GRADIENT_STOPS[card.look.theme];
  const done = Boolean(card.completed);
  const edition = editionOf(card.look);
  const art =
    !done && (edition === 'gilt' || edition === 'glass')
      ? decorativePlate(edition, card.look.pattern)
      : printingPlate(card.look.pattern, done ? palette.foil : palette.light, done);

  return {
    bg: done ? palette.dark : palette.light,
    ink: done ? palette.foil : palette.ink,
    stroke: done ? palette.dark : palette.stroke,
    dark: palette.dark,
    foil: palette.foil,
    light: palette.light,
    art,
    edition,
    stops,
  };
}
