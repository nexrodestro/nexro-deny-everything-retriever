// Deny Everything: golden retriever in an exploded sofa cushion.
// Dependency-free SDF rasterizer -> 1024x1024 PNG. Deterministic (fixed seed).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024;
const buf = new Uint8ClampedArray(W * H * 4);

type RGB = [number, number, number];
const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const C = {
  wall: hex("#f3e2c7"), wallShade: hex("#ecd3ac"), floor: hex("#b07a4f"), floorDark: hex("#96643e"),
  rug: hex("#b24a3c"), rugDark: hex("#9c3d31"),
  teal: hex("#1f6f6b"), tealLight: hex("#2c857f"), tealDark: hex("#16524f"),
  ink: hex("#23302f"), fluff: hex("#fffdf8"), fluffShade: hex("#d6e0e8"),
  gold: hex("#e8a33d"), goldLight: hex("#f4ba5c"), goldDark: hex("#c97b26"),
  cream: hex("#f7dcb0"), collar: hex("#c63434"), pink: hex("#f2a0a0"), white: hex("#ffffff"),
};

// fixed-seed rng
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };

function blend(x: number, y: number, col: RGB, a: number) {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  buf[i] = col[0] * a + buf[i] * (1 - a);
  buf[i + 1] = col[1] * a + buf[i + 1] * (1 - a);
  buf[i + 2] = col[2] * a + buf[i + 2] * (1 - a);
  buf[i + 3] = 255;
}

// Fill an SDF (negative inside) with analytic AA. expand>0 grows the shape.
type SDF = (x: number, y: number) => number;
function fill(sdf: SDF, col: RGB, bbox: [number, number, number, number], expand = 0) {
  const [x0, y0, x1, y1] = bbox.map((v, i) => Math.max(0, Math.min(i % 2 ? H : W, Math.floor(v)))) as [number, number, number, number];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = sdf(x + 0.5, y + 0.5) - expand;
    blend(x, y, col, Math.max(0, Math.min(1, 0.5 - d)));
  }
}
const bb = (cx: number, cy: number, r: number): [number, number, number, number] => [cx - r - 12, cy - r - 12, cx + r + 12, cy + r + 12];

const circle = (cx: number, cy: number, r: number): SDF => (x, y) => Math.hypot(x - cx, y - cy) - r;
const ellipse = (cx: number, cy: number, rx: number, ry: number, rot = 0): SDF => (x, y) => {
  let dx = x - cx, dy = y - cy;
  if (rot) { const c = Math.cos(rot), s = Math.sin(rot); const t = dx * c + dy * s; dy = -dx * s + dy * c; dx = t; }
  const q = Math.hypot(dx / rx, dy / ry);
  return (q - 1) * Math.min(rx, ry);
};
const rrect = (cx: number, cy: number, hw: number, hh: number, r: number): SDF => (x, y) => {
  const qx = Math.abs(x - cx) - (hw - r), qy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const capsule = (ax: number, ay: number, bx: number, by: number, r: number): SDF => (x, y) => {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (ax + vx * t), y - (ay + vy * t)) - r;
};
function polySDF(pts: [number, number][]): SDF {
  return (x, y) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      const vx = xj - xi, vy = yj - yi;
      const t = Math.max(0, Math.min(1, ((x - xi) * vx + (y - yi) * vy) / (vx * vx + vy * vy || 1)));
      d = Math.min(d, Math.hypot(x - (xi + vx * t), y - (yi + vy * t)));
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside ? -d : d;
  };
}
const polyBB = (pts: [number, number][]): [number, number, number, number] => [
  Math.min(...pts.map(p => p[0])) - 12, Math.min(...pts.map(p => p[1])) - 12,
  Math.max(...pts.map(p => p[0])) + 12, Math.max(...pts.map(p => p[1])) + 12];
// shape with ink outline: ink expanded, then fill
function outlined(sdf: SDF, col: RGB, box: [number, number, number, number], outline = 5) {
  if (outline > 0) fill(sdf, C.ink, box, outline);
  fill(sdf, col, box, 0);
}
function strokeLine(pts: [number, number][], col: RGB, width: number) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    fill(capsule(ax, ay, bx, by, width / 2), col,
      [Math.min(ax, bx) - width, Math.min(ay, by) - width, Math.max(ax, bx) + width, Math.max(ay, by) + width]);
  }
}
// a fluff puff: grey-blue underlay + cluster of white circles
function puff(cx: number, cy: number, r: number, outline = false) {
  const blobs: [number, number, number][] = [[0, 0, 0.72], [-0.55, 0.18, 0.5], [0.55, 0.15, 0.52], [-0.25, -0.42, 0.48], [0.3, -0.4, 0.46], [0, 0.38, 0.5]];
  for (const [dx, dy, s] of blobs) fill(circle(cx + dx * r, cy + dy * r + r * 0.16, s * r), C.fluffShade, bb(cx + dx * r, cy + dy * r, s * r));
  if (outline) for (const [dx, dy, s] of blobs) fill(circle(cx + dx * r, cy + dy * r, s * r), C.ink, bb(cx + dx * r, cy + dy * r, s * r), 3.5);
  for (const [dx, dy, s] of blobs) fill(circle(cx + dx * r, cy + dy * r, s * r), C.fluff, bb(cx + dx * r, cy + dy * r, s * r));
}

// ---------- room ----------
fill(rrect(512, 320, 512, 320, 0), C.wall, [0, 0, W, 645]);
fill(rrect(512, 832, 512, 192, 0), C.floor, [0, 640, W, H]);
for (let i = 0; i < 5; i++) strokeLine([[0, 690 + i * 72], [W, 690 + i * 72]], C.floorDark, 4);
for (let i = 0; i < 7; i++) strokeLine([[80 + i * 150, 640 + (i % 3) * 70], [80 + i * 150, 712 + (i % 3) * 70]], C.floorDark, 4);
outlined(ellipse(512, 872, 452, 128), C.rug, bb(512, 872, 470), 5);
fill(ellipse(512, 872, 392, 100), C.rugDark, bb(512, 872, 410));

// crooked picture frame, knocked askew (rotated quad), fluff on its corner
{
  const cx = 158, cy = 168, hw = 108, hh = 82, a = -0.16, ca = Math.cos(a), sa = Math.sin(a);
  const rot = (dx: number, dy: number): [number, number] => [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca];
  const outer: [number, number][] = [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)];
  const inner: [number, number][] = [rot(-hw + 18, -hh + 18), rot(hw - 18, -hh + 18), rot(hw - 18, hh - 18), rot(-hw + 18, hh - 18)];
  outlined(polySDF(outer), hex("#8a5a33"), polyBB(outer), 5);
  fill(polySDF(inner), hex("#bfe0e8"), polyBB(inner));
  // little house + sun inside the picture
  const sun = rot(48, -34); fill(circle(sun[0], sun[1], 20), hex("#f6c453"), bb(sun[0], sun[1], 24));
  const house: [number, number][] = [rot(-52, 44), rot(-52, -2), rot(-18, -30), rot(16, -2), rot(16, 44)];
  fill(polySDF(house), hex("#d97b4f"), polyBB(house));
  puff(rot(hw, -hh)[0], rot(hw, -hh)[1], 34);
}

// ---------- sofa ----------
outlined(rrect(512, 472, 342, 178, 62), C.teal, [150, 280, 874, 665], 6);            // backrest
fill(rrect(512, 462, 300, 140, 48), C.tealLight, [200, 310, 824, 615]);              // back cushion glow
strokeLine([[512, 330], [512, 600]], C.tealDark, 6);                                  // cushion seam
outlined(rrect(512, 712, 352, 84, 34), C.tealDark, [145, 615, 879, 810], 6);         // seat base
for (const lx of [225, 799]) outlined(rrect(lx, 812, 20, 30, 8), hex("#6e4525"), bb(lx, 812, 42), 4); // legs

// exploded centre cushion: torn fabric flaps radiating behind the dog
const flap = (pts: [number, number][], col: RGB) => outlined(polySDF(pts), col, polyBB(pts), 5);
flap([[430, 580], [288, 392], [366, 382], [472, 520]], C.tealDark);
flap([[594, 580], [736, 392], [658, 382], [552, 520]], C.tealDark);
flap([[512, 540], [452, 392], [512, 372], [572, 392]], C.teal);
flap([[448, 620], [282, 548], [300, 462], [464, 540]], C.tealLight);
flap([[576, 620], [742, 548], [724, 462], [560, 540]], C.tealLight);

// sofa arms (over cushion halves), fluff on both armrests
outlined(rrect(212, 622, 74, 142, 40), C.teal, [125, 465, 300, 780], 6);
outlined(rrect(812, 622, 74, 142, 40), C.teal, [724, 465, 899, 780], 6);
fill(ellipse(212, 508, 62, 30), C.tealLight, bb(212, 508, 80));
fill(ellipse(812, 508, 62, 30), C.tealLight, bb(812, 508, 80));
puff(196, 478, 44); puff(250, 492, 32); puff(828, 478, 44); puff(774, 492, 32);

// split cushion halves peeled outward, jagged cream torn lining facing centre
const jag = (x0: number, y0: number, x1: number, y1: number, n: number, amp: number): [number, number][] => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, off = i % 2 ? amp : -amp;
    pts.push([x0 + (x1 - x0) * t + off, y0 + (y1 - y0) * t]);
  }
  return pts;
};
{
  const leftHalf: [number, number][] = [[262, 606], [400, 584], ...jag(400, 584, 408, 730, 6, 15), [278, 752]];
  outlined(polySDF(leftHalf), C.tealLight, polyBB(leftHalf), 6);
  const leftLining: [number, number][] = [[358, 596], ...jag(400, 584, 408, 730, 6, 15), [366, 728]];
  fill(polySDF(leftLining), C.cream, polyBB(leftLining));
  const rightHalf: [number, number][] = [[762, 606], [624, 584], ...jag(624, 584, 616, 730, 6, 15), [746, 752]];
  outlined(polySDF(rightHalf), C.tealLight, polyBB(rightHalf), 6);
  const rightLining: [number, number][] = [[666, 596], ...jag(624, 584, 616, 730, 6, 15), [658, 728]];
  fill(polySDF(rightLining), C.cream, polyBB(rightLining));
  // dangling stuffing strands from the torn edges
  for (const [sx, sy] of [[404, 640], [410, 692], [620, 640], [614, 692]] as [number, number][])
    strokeLine([[sx, sy], [sx + (sx < 512 ? -14 : 14), sy + 44], [sx + (sx < 512 ? -4 : 4), sy + 78]], C.fluffShade, 7);
}


// airborne puffs around the explosion
for (const [x, y, r] of [[318, 356, 40], [706, 340, 46], [262, 452, 30], [766, 448, 32], [392, 292, 28], [640, 282, 30], [150, 330, 26], [884, 322, 28]] as [number, number, number][])
  puff(x, y, r);

// fluff crater the dog sits in (behind body, wide drift)
for (const [x, y, r] of [[392, 716, 74], [512, 738, 88], [632, 716, 74], [448, 690, 56], [580, 690, 56]] as [number, number, number][])
  puff(x, y, r);

// tail raised to the right, behind body
outlined(capsule(630, 700, 764, 632, 27), C.gold, [590, 540, 810, 740], 5);
fill(ellipse(770, 626, 24, 32, 0.9), C.cream, bb(770, 626, 48));

// ---------- dog, dead centre, sitting proud ----------
outlined(ellipse(512, 622, 152, 178), C.gold, bb(512, 622, 200), 6);                  // body
fill(ellipse(512, 656, 92, 128), C.cream, bb(512, 656, 150));                         // chest
// haunches
outlined(ellipse(392, 724, 66, 52, -0.4), C.goldDark, bb(392, 724, 90), 5);
outlined(ellipse(632, 724, 66, 52, 0.4), C.goldDark, bb(632, 724, 90), 5);
// front legs planted straight down, paws buried in fluff
outlined(capsule(456, 640, 452, 782, 34), C.goldLight, [405, 595, 505, 830], 5);
outlined(capsule(568, 640, 572, 782, 34), C.goldLight, [520, 595, 620, 830], 5);
outlined(ellipse(450, 792, 46, 28), C.cream, bb(450, 792, 62), 5);
outlined(ellipse(574, 792, 46, 28), C.cream, bb(574, 792, 62), 5);
for (const px of [450, 574]) for (const off of [-16, 0, 16]) strokeLine([[px + off, 800], [px + off, 814]], C.ink, 4);

// ears (darker gold, floppy) behind head
outlined(ellipse(392, 402, 52, 112, 0.28), C.goldDark, bb(392, 402, 140), 6);
outlined(ellipse(632, 402, 52, 112, -0.28), C.goldDark, bb(632, 402, 140), 6);
// head
outlined(circle(512, 392, 138), C.goldLight, bb(512, 392, 160), 6);
fill(ellipse(512, 330, 96, 62), C.gold, bb(512, 330, 120));                            // crown shading
// muzzle
outlined(ellipse(512, 462, 82, 58), C.cream, bb(512, 462, 105), 5);
outlined(ellipse(512, 436, 34, 24), C.ink, bb(512, 436, 50), 0);                      // nose
fill(ellipse(500, 428, 12, 7, -0.4), C.white, bb(500, 428, 22));                       // nose shine
// flat mouth, one upturned smirk end (the denial)
strokeLine([[512, 458], [512, 478]], C.ink, 6);
strokeLine([[452, 492], [512, 484], [566, 484], [584, 468]], C.ink, 7);
// half-lidded eyes, pupils slid sideways (looking away from the wreckage)
for (const ex of [452, 572]) {
  outlined(ellipse(ex, 386, 34, 30), C.white, bb(ex, 386, 50), 5);
  fill(circle(ex + 16, 392, 13), C.ink, bb(ex + 16, 392, 20));                        // pupil, slid right
  fill(circle(ex + 20, 387, 4.5), C.white, bb(ex + 20, 387, 10));
  // heavy lid covering top half
  fill(ellipse(ex, 362, 38, 22), C.gold, bb(ex, 362, 55));
  strokeLine([[ex - 36, 378], [ex, 370], [ex + 36, 378]], C.ink, 7);                  // lid line
  // raised innocent brow
  strokeLine([[ex - 36, 330], [ex - 10, 318], [ex + 22, 320], [ex + 38, 330]], C.goldDark, 10);
}
// blush
fill(ellipse(408, 452, 30, 16), C.pink, bb(408, 452, 45));
fill(ellipse(616, 452, 30, 16), C.pink, bb(616, 452, 45));
// red collar + gold tag
{
  const collar: [number, number][] = [[438, 518], [586, 518], [578, 548], [446, 548]];
  outlined(polySDF(collar), C.collar, polyBB(collar), 5);
  outlined(circle(512, 562, 20), hex("#f6c453"), bb(512, 568, 34), 4);
  fill(circle(512, 562, 8), hex("#d99a26"), bb(512, 568, 16));
}

// evidence on the dog: fluff wig, nose, shoulder, paws
puff(512, 240, 56, true); puff(448, 258, 38); puff(578, 256, 40); puff(512, 214, 34);
puff(562, 452, 18); puff(618, 566, 34); puff(424, 760, 40); puff(604, 766, 38); puff(512, 806, 48);

// foreground fluff drifts across the rug + stray tufts
for (const [x, y, r] of [[196, 838, 58], [330, 884, 66], [512, 902, 72], [700, 884, 64], [838, 836, 56],
  [120, 760, 40], [908, 758, 42], [262, 800, 44], [762, 802, 44]] as [number, number, number][]) puff(x, y, r);
for (let i = 0; i < 26; i++) {
  const tx = 70 + rnd() * 884, ty = 120 + rnd() * 560;
  if (tx > 340 && tx < 690 && ty > 200 && ty < 580) continue; // keep the face clear
  puff(tx, ty, 10 + rnd() * 14);
}

// ---------- speech bubble: the denial in words ----------
{
  const tail: [number, number][] = [[700, 196], [624, 300], [756, 214]];
  outlined(polySDF(tail), C.white, polyBB(tail), 5);
  outlined(rrect(758, 128, 238, 96, 44), C.white, [505, 20, 1010, 240], 6);
  fill(rrect(758, 128, 230, 88, 40), C.white, [515, 30, 1000, 230]); // clean tail join
}
// hand-lettered stroke font (polylines per glyph, unit box 0..1, y down)
const GLYPH: Record<string, [number, number][][]> = {
  I: [[[0.5, 0], [0.5, 1]], [[0.2, 0], [0.8, 0]], [[0.2, 1], [0.8, 1]]],
  T: [[[0.05, 0], [0.95, 0]], [[0.5, 0], [0.5, 1]]],
  W: [[[0, 0], [0.22, 1], [0.5, 0.25], [0.78, 1], [1, 0]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.24, 0.62], [0.76, 0.62]]],
  S: [[[0.88, 0.16], [0.55, 0], [0.2, 0.1], [0.14, 0.36], [0.5, 0.52], [0.86, 0.64], [0.8, 0.9], [0.45, 1], [0.12, 0.86]]],
  L: [[[0.18, 0], [0.18, 1], [0.88, 1]]],
  R: [[[0.18, 1], [0.18, 0], [0.68, 0], [0.9, 0.2], [0.68, 0.48], [0.18, 0.48]], [[0.55, 0.48], [0.92, 1]]],
  E: [[[0.86, 0], [0.18, 0], [0.18, 1], [0.88, 1]], [[0.18, 0.5], [0.72, 0.5]]],
  D: [[[0.18, 0], [0.18, 1]], [[0.18, 0], [0.6, 0], [0.92, 0.3], [0.92, 0.7], [0.6, 1], [0.18, 1]]],
  Y: [[[0, 0], [0.5, 0.45], [1, 0]], [[0.5, 0.45], [0.5, 1]]],
  K: [[[0.18, 0], [0.18, 1]], [[0.9, 0], [0.22, 0.52], [0.92, 1]]],
  H: [[[0.16, 0], [0.16, 1]], [[0.84, 0], [0.84, 1]], [[0.16, 0.5], [0.84, 0.5]]],
  ".": [[[0.5, 0.94], [0.52, 1]]],
};
function drawText(text: string, cx: number, cy: number, size: number) {
  const adv = size * 0.78, total = adv * text.length - size * 0.22;
  let x = cx - total / 2;
  for (const ch of text) {
    const g = GLYPH[ch];
    if (g) for (const line of g)
      strokeLine(line.map(([gx, gy]) => [x + gx * size * 0.62, cy - size / 2 + gy * size] as [number, number]), C.ink, size * 0.13);
    x += adv;
  }
}
drawText("IT WAS ALREADY", 758, 96, 43);
drawText("LIKE THIS.", 758, 166, 43);

// ---------- PNG encode (CRC32 + zlib) ----------
const crcTable = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(data: Uint8Array): number {
  let c = -1;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0;
  raw.set(buf.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} ${png.length} bytes ${W}x${H}`);
