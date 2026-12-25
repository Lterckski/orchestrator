import type { Owner } from '@orchestrator/engine';
import type { Mood } from './desks';

/* The pixel agents: Claude is a red panda, Antigravity an octopus that floats above its seat.
   Everything is drawn as rectangles on a small canvas, one frame at a time, at 8 frames a second. */
export const W = 192;
export const H = 72;
/** The frame shown when motion is off. */
export const STILL = 64;

type Ctx = Pick<CanvasRenderingContext2D, 'clearRect' | 'fillRect' | 'fillStyle'>;
type Point = [number, number];
/** Base, light and dark. */
type Shades = [string, string, string];

const DESK = 50; // top of the desk
const CX = 76; // middle of the agent
const INK = '#14161d';
const FUR: Shades = ['#d97757', '#f09a74', '#a94f38'];
const FUR_DARK: Shades = ['#8d3f30', '#a94f38', '#6d2f28'];
const SKIN: Shades = ['#6e9bea', '#a3c3ff', '#4a6fc0'];
const BROWN = '#4c2a2b';
const CREAM = '#ffe9d2';
const NAVY = '#1b2547';
const BRASS = '#e2b45c';
const GREEN = '#6fbf8e';
const RED = '#e5735c';
const SCREEN = { claude: [FUR[0], '#f3b598'], agy: [SKIN[0], '#b9d0ff'] };

let c: Ctx;
const rect = (x: number, y: number, w: number, h: number, color: string) => {
  c.fillStyle = color;
  c.fillRect(Math.round(x), Math.round(y), w, h);
};
const wave = (t: number, every: number, size: number) => Math.round(Math.sin((t / every) * Math.PI * 2) * size);

/** A rounded shape from the half-width of each row, lit from the top left. */
function form(x: number, y: number, rows: number[], [base, light, dark]: Shades) {
  rows.forEach((half, i) => {
    const foot = i > rows.length - 3;
    rect(x - half, y + i, half * 2, 1, foot ? dark : base);
    if (foot) return;
    const shade = Math.max(1, Math.round(half * 0.22));
    rect(x + half - shade, y + i, shade, 1, dark);
    if (i < rows.length * 0.6) rect(x - half, y + i, i < 2 ? half : 2, 1, light);
  });
}

function line(x0: number, y0: number, x1: number, y1: number, width: number, color: string) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) rect(x0 + ((x1 - x0) * i) / n - width / 2, y0 + ((y1 - y0) * i) / n - width / 2, width, width, color);
}

/** An arm bent at the elbow, with a hand on the end. */
function arm(x0: number, y0: number, x1: number, y1: number, width: number, color: string, hand: string, bend: number) {
  const mx = (x0 + x1) / 2 + bend;
  const my = (y0 + y1) / 2 + 2;
  line(x0, y0, mx, my, width, color);
  line(mx, my, x1, y1, width, color);
  rect(x1 - 2, y1 - 2, 4, 4, hand);
}

/* ---- What the body does in each mood, for both agents. Hands are measured from CX. ---- */
interface Pose {
  eyes: 'open' | 'shut' | 'happy';
  look: Point;
  dy: number;
  left: Point;
  right: Point;
  mouth: 'flat' | 'smile' | 'o' | 'grit' | 'sleep';
  /** What the right hand holds. */
  holds?: 'lens' | 'wrench' | 'mug';
  ball?: Point;
  hit?: boolean;
  cheer?: boolean;
}

function poseFor(mood: Mood, t: number): Pose {
  const p: Pose = { eyes: t % 34 < 2 ? 'shut' : 'open', look: [0, 0], dy: 0, left: [-9, 49], right: [9, 49], mouth: 'flat' };
  if (mood === 'working') {
    if (t % 72 > 58) return { ...p, look: [0, -1], left: [-2, 49], mouth: 'o' }; // stops to think
    const tap = t % 4 < 2 ? 0 : 2;
    return { ...p, look: [1, 1], left: [-2, 47 + tap], right: [9, 49 - tap], dy: t % 8 < 4 ? 0 : 1 };
  }
  if (mood === 'reviewing') {
    const k = Math.floor(t / 10) % 4;
    return { ...p, look: [[-1, 0, 1, 0][k], k % 2], holds: 'lens', right: [15, 39], mouth: 'o', dy: k % 2 };
  }
  if (mood === 'fixing') {
    const hit = t % 8 > 3;
    return { ...p, look: [1, 0], mouth: 'grit', holds: 'wrench', hit, right: hit ? [25, 34] : [20, 25], dy: hit ? 1 : 0 };
  }
  if (mood === 'held') return { ...p, eyes: 'shut', dy: t % 24 < 12 ? 3 : 4, left: [-11, 50], right: [11, 50], mouth: 'sleep' };
  if (mood === 'done') {
    const happy: Pose = { ...p, eyes: 'happy', mouth: 'smile' };
    if (t < 32) {
      const up = t % 4 < 2 ? 0 : 3;
      return { ...happy, cheer: true, dy: up ? -2 : 0, left: [-20, 21 - up], right: [20, 21 - up] };
    }
    return { ...happy, holds: 'mug', right: t % 88 > 56 && t % 88 < 74 ? [9, 39] : [16, 46] };
  }
  const k = t % 24; // idle: tosses a ball
  const up = Math.round(88 * (k / 23) * (1 - k / 23));
  return { ...p, right: [22, k < 3 || k > 21 ? 40 : 42], ball: [22, 36 - up], look: [1, up > 8 ? -1 : 0], mouth: 'smile' };
}

function eye(x: number, y: number, { eyes, look }: Pose, color: string) {
  if (eyes === 'shut') return rect(x, y + 2, 4, 1, color);
  if (eyes === 'happy') {
    rect(x, y + 2, 1, 1, color);
    rect(x + 1, y + 1, 2, 1, color);
    return rect(x + 3, y + 2, 1, 1, color);
  }
  rect(x, y, 3, 4, color);
  rect(x + 1 + look[0], y + 1 + look[1], 1, 1, '#fff');
}

function mouth(y: number, { mouth: kind }: Pose, color: string) {
  if (kind === 'smile') {
    rect(CX - 3, y, 1, 1, color);
    rect(CX - 2, y + 1, 4, 1, color);
    rect(CX + 2, y, 1, 1, color);
  } else if (kind === 'o') rect(CX - 1, y, 2, 2, color);
  else if (kind === 'sleep') rect(CX - 1, y, 2, 1, color);
  else if (kind === 'grit') {
    rect(CX - 2, y, 5, 2, color);
    rect(CX - 1, y, 1, 1, '#fff');
    rect(CX + 1, y, 1, 1, '#fff');
  } else {
    rect(CX - 2, y, 1, 1, color);
    rect(CX - 1, y + 1, 2, 1, color);
    rect(CX + 1, y, 1, 1, color);
  }
}

/* ---- The two agents. Each returns where its arms start, their look, and where the magnifying glass goes. ---- */
interface Body {
  shoulder: Point;
  width: number;
  arm: string;
  hand: string;
  lens: Point;
}

function panda(p: Pose, t: number): Body {
  const y = 14 + p.dy;
  const sway = wave(t, 20, 2);
  const tail: [number, number, number][] = [[-15, 47, 4], [-19, 44, 4], [-22, 40, 4], [-24, 35, 4], [-24, 30, 3]];
  tail.forEach(([dx, ty, s], i) => form(CX + dx + (i > 1 ? sway : 0), ty - s, [s - 1, s, s, s, s, s - 1], i % 2 ? FUR_DARK : FUR));
  form(CX, 33 + p.dy, [7, 9, 10, 11, 11, 12, 12, 12, 13, 13, 13, 13, 13, 13, 13, 13, 13], [BROWN, '#633a38', '#38201f']);
  const twitch = t % 40 < 3 ? 1 : 0;
  for (const [x, ey] of [[CX - 12, y], [CX + 12, y - twitch]]) {
    form(x, ey - 3, [2, 4, 5, 5, 5, 5, 4], FUR);
    form(x, ey - 1, [1, 2, 2, 2], [CREAM, CREAM, '#e8c3a4']);
  }
  form(CX, y, [8, 11, 13, 14, 15, 15, 16, 16, 16, 16, 16, 16, 15, 15, 14, 13, 11, 8], FUR);
  for (const [x, dy, w, h, color] of [
    [-11, 4, 5, 2, CREAM], [6, 4, 5, 2, CREAM], // brows
    [-15, 10, 5, 4, CREAM], [10, 10, 5, 4, CREAM], // cheeks
    [-9, 12, 3, 3, FUR[2]], [6, 12, 3, 3, FUR[2]],
  ] as const) rect(CX + x, y + dy, w, h, color);
  form(CX, y + 10, [3, 5, 6, 6, 6, 5, 4], [CREAM, '#fff6ea', '#e8c3a4']);
  rect(CX - 2, y + 10, 4, 2, BROWN);
  mouth(y + 13, p, BROWN);
  eye(CX - 10, y + 7, p, BROWN);
  eye(CX + 7, y + 7, p, BROWN);
  if (p.holds === 'wrench') {
    rect(CX - 9, y + 5, 3, 1, BROWN);
    rect(CX + 6, y + 5, 3, 1, BROWN);
  }
  // scarf
  rect(CX - 10, y + 18, 20, 2, '#3f8f86');
  rect(CX - 10, y + 20, 20, 1, '#2d6b66');
  rect(CX - 8, y + 21, 4, 6, '#3f8f86');
  rect(CX - 8, y + 25, 4, 1, CREAM);
  return { shoulder: [10, 40 + p.dy], width: 5, arm: '#5a3432', hand: '#7a4a45', lens: [CX + 9, y + 9] };
}

function octopus(p: Pose, t: number): Body {
  const float = p.mouth === 'sleep' ? 0 : wave(t, 24, 2);
  const y = 11 + p.dy + float;
  rect(CX - 13, 49, 26, 1, 'rgba(0,0,0,.35)');
  [-14, -8, 8, 14].forEach((dx, i) => {
    const k = wave(t + i * 5, 16, 2);
    line(CX + dx * 0.7, y + 24, CX + dx + k, y + 31, 4, SKIN[2]);
    line(CX + dx + k, y + 31, CX + dx * 1.35 + k, y + 35, 3, SKIN[0]);
  });
  form(CX, y, [6, 10, 12, 14, 15, 16, 17, 17, 18, 18, 18, 18, 18, 18, 18, 17, 17, 16, 15, 15, 14, 14, 13, 13, 13, 12], SKIN);
  for (const [x, dy, w, h, color] of [
    [-11, 4, 4, 2, '#dce8ff'], [-13, 6, 2, 2, '#dce8ff'], // shine
    [4, 3, 2, 2, SKIN[2]], [8, 5, 3, 2, SKIN[2]], [1, 1, 2, 1, SKIN[2]], // spots
    [-14, 15, 4, 2, '#f2a0b8'], [9, 15, 4, 2, '#f2a0b8'], // cheeks
  ] as const) rect(CX + x, y + dy, w, h, color);
  eye(CX - 9, y + 10, p, NAVY);
  eye(CX + 6, y + 10, p, NAVY);
  if (p.holds === 'wrench') {
    rect(CX - 9, y + 8, 4, 1, NAVY);
    rect(CX + 6, y + 8, 4, 1, NAVY);
  }
  mouth(y + 15, p, NAVY);
  return { shoulder: [11, 36 + p.dy + float], width: 4, arm: SKIN[0], hand: SKIN[1], lens: [CX + 8, y + 12] };
}

/* ---- The room ---- */
function shelf(x: number, y: number, w: number) {
  rect(x, y, w, 2, '#775446');
  rect(x, y + 2, w, 1, '#4a332d');
  rect(x + 3, y + 3, 1, 2, '#4a332d');
  rect(x + w - 4, y + 3, 1, 2, '#4a332d');
}

function books(x: number, y: number, list: [number, number, string][]) {
  for (const [w, h, color] of list) {
    rect(x, y - h, w, h, color);
    rect(x, y - h + 2, w, 1, 'rgba(255,255,255,.25)');
    x += w;
  }
}

function plant(x: number, y: number, [base, light, dark]: Shades, t: number) {
  const sway = wave(t, 48, 1);
  [[-6, -9], [-3, -13], [1, -15], [4, -12], [7, -8]].forEach(([dx, dy], i) => {
    const k = i % 2 ? sway : 0;
    line(x, y - 5, x + dx + k, y + dy, 2, i % 2 ? '#4f9a6b' : '#3b7a57');
    rect(x + dx - 1 + k, y + dy - 1, 3, 3, i % 2 ? GREEN : '#4f9a6b');
  });
  rect(x - 4, y - 6, 9, 6, base);
  rect(x - 4, y - 6, 9, 1, light);
  rect(x + 3, y - 5, 2, 5, dark);
}

function frameWindow(x: number, y: number, w: number, h: number, view: () => void) {
  rect(x - 2, y - 2, w + 4, h + 4, '#5b4037');
  view();
  rect(x + w / 2 - 0.5, y, 1, h, '#5b4037');
  rect(x - 3, y + h + 1, w + 6, 2, '#775446');
}

/** Claude's window: hills under the moon. */
function nightView(t: number) {
  rect(12, 14, 36, 13, '#1a2350');
  rect(12, 27, 36, 11, '#2c3a78');
  [[4, 5], [12, 9], [21, 4], [29, 11], [8, 15], [25, 16], [33, 18]].forEach(([x, y], i) => {
    if ((t + i * 9) % 40 > 3) rect(12 + x, 14 + y, 1, 1, i % 3 ? '#aab4d8' : '#fff');
  });
  form(40, 17, [2, 3, 4, 4, 3, 2], ['#ffeec2', '#fff', '#e8c988']);
  for (const [x, h] of [[17, 9], [24, 12], [33, 8], [42, 11]]) {
    form(x, 38 - h, Array.from({ length: h }, (_, i) => 1 + (i >> 1)), ['#1b3a40', '#24494c', '#142c33']);
  }
}

/** Antigravity's window: under the sea. */
function seaView(t: number) {
  rect(150, 13, 34, 14, '#16475f');
  rect(150, 27, 34, 12, '#123a50');
  const swim = (t >> 1) % 52;
  if (swim < 28) {
    rect(180 - swim, 21, 4, 2, '#ffb36b');
    rect(184 - swim, 20, 1, 4, '#ffb36b');
  }
  [[155, 9], [163, 6], [177, 11]].forEach(([x, h], i) => {
    for (let k = 0; k < h; k++) rect(x + ((k + (t >> 3)) % 4 < 2 ? 0 : 1), 38 - k, 2, 1, i % 2 ? '#e58a8a' : '#4f9a6b');
  });
  for (let i = 0; i < 4; i++) rect(156 + i * 7, 38 - ((t + i * 13) % 26), 1, 1, '#bfe9f2');
}

function room(owner: Owner, t: number, awake: boolean) {
  rect(0, 0, W, 58, '#262341');
  for (let x = 0; x < W; x += 16) rect(x, 0, 1, 58, '#201d38');
  rect(0, 0, W, 3, '#1b1931');
  rect(0, 58, W, 14, '#1a1730');
  rect(0, 58, W, 1, '#38335c');
  for (let i = 0; i < 12; i++) { // string lights
    const x = 6 + i * 16;
    const dip = Math.round(4 * Math.sin((i % 4) * 0.8));
    rect(x, 4 + dip, 3, 3, awake && (t + i * 6) % 48 < 40 ? ['#ffd98a', '#f2a0b8', '#8fd8c8'][i % 3] : '#4a4468');
    rect(x - 7, 3 + (dip >> 1), 14, 1, '#38335c');
  }
  if (owner === 'claude') {
    frameWindow(12, 14, 36, 24, () => nightView(t));
    shelf(152, 26, 34);
    books(155, 26, [[3, 9, FUR[0]], [3, 11, '#3f8f86'], [4, 8, BRASS], [2, 10, '#8d5fa8'], [3, 9, SKIN[0]]]);
    plant(178, 26, ['#c86a4c', '#e08a68', '#94472f'], t);
    rect(CX - 15, 26, 30, 26, '#38335c'); // chair
    rect(CX - 14, 25, 28, 1, '#38335c');
  } else {
    frameWindow(150, 13, 34, 26, () => seaView(t));
    shelf(8, 28, 38);
    books(11, 28, [[4, 8, SKIN[0]], [2, 11, '#f2a0b8'], [3, 9, '#3f8f86']]);
    form(29, 20, [3, 5, 6, 6, 5, 4, 3, 5], ['#f3d6c0', '#fff', '#c99c86']); // shell
    plant(41, 28, ['#8a7bd0', '#b0a4ee', '#5f529c'], t);
  }
}

/** What stands on the right end of the desk: Claude's lamp, or Antigravity's pencils. */
function deskProp(owner: Owner, awake: boolean) {
  if (owner === 'agy') {
    line(152, 44, 150, 37, 2, BRASS);
    line(155, 44, 155, 35, 2, '#f2a0b8');
    line(158, 44, 161, 38, 2, '#8fd8c8');
    rect(150, 42, 11, 8, '#8a7bd0');
    rect(150, 42, 11, 1, '#b0a4ee');
    rect(158, 43, 3, 7, '#5f529c');
    return;
  }
  rect(147, 49, 9, 1, '#2a2430');
  rect(151, 37, 1, 12, '#5f656e');
  line(151, 37, 156, 32, 1, '#5f656e');
  form(157, 29, [2, 3, 4, 5], [BRASS, '#fff0c8', '#a87b38']);
  if (!awake) return;
  rect(154, 33, 7, 1, '#fff3cf');
  for (let i = 0; i < 16; i++) rect(154 - (i >> 1), 34 + i, 7 + (i >> 1) * 2, 1, 'rgba(255,214,130,.10)');
}

function monitor(owner: Owner, mood: Mood, t: number) {
  rect(119, 42, 6, 6, '#4a2f26');
  rect(113, 48, 18, 2, '#4a2f26');
  rect(104, 17, 36, 25, '#6f4836');
  rect(139, 18, 1, 24, '#4a2f26');
  rect(104, 41, 36, 1, '#4a2f26');
  const [x, y] = [106, 19];
  rect(x, y, 32, 20, mood === 'held' ? '#0c0e14' : '#10141f');
  const lines = [[0, 9], [3, 14], [6, 8], [6, 17], [3, 11], [0, 5], [0, 12], [3, 9], [6, 15], [3, 6]];
  const [color, pale] = SCREEN[owner];
  if (mood === 'working') { // code being typed
    const s = t >> 2;
    for (let i = 0; i < 6; i++) {
      const [indent, full] = lines[(i + (s >> 2)) % lines.length];
      const len = i === 5 ? Math.min(full, (s % 4) * 5) : full;
      rect(x + 2 + indent, y + 2 + i * 3, len, 2, i % 3 === 1 ? pale : color);
      if (i === 5 && t % 4 < 2) rect(x + 3 + indent + len, y + 17, 1, 2, '#fff');
    }
  } else if (mood === 'reviewing') { // a diff, read line by line
    rect(x, y + 1 + (Math.floor(t / 10) % 6) * 3, 32, 3, '#2a3346');
    for (let i = 0; i < 6; i++) {
      const mark = i % 3 ? GREEN : RED;
      rect(x + 2, y + 2 + i * 3, 1, 1, mark);
      rect(x + 5, y + 2 + i * 3, lines[i][1] + 6, 1, mark);
    }
  } else if (mood === 'fixing') { // review points turning green
    for (let i = 0; i < 5; i++) {
      const fixed = i < Math.floor(t / 16) % 5;
      rect(x + 2, y + 2 + i * 4, 2, 2, fixed ? GREEN : BRASS);
      rect(x + 6, y + 2 + i * 4, lines[i][1] + 6, 2, fixed ? '#3f7658' : '#8a6a34');
    }
  } else if (mood === 'done') {
    for (const [dx, dy] of [[9, 9], [11, 11], [13, 13], [15, 11], [17, 9], [19, 7], [21, 5]]) rect(x + dx, y + dy, 3, 3, GREEN);
  } else if (mood === 'held') {
    rect(x + 12, y + 6, 3, 8, '#7a6334');
    rect(x + 18, y + 6, 3, 8, '#7a6334');
  } else { // a drifting screen saver
    const [dx, dy] = [2 + Math.abs(((t >> 1) % 46) - 23), 2 + Math.abs(((t >> 2) % 24) - 12)];
    rect(x + dx, y + dy, 5, 3, color);
    rect(x + dx + 1, y + dy, 2, 1, pale);
  }
}

function mug(x: number, y: number, t: number, hot: boolean) {
  const color = '#f3ead8';
  rect(x, y - 6, 6, 6, color);
  rect(x, y - 6, 6, 1, '#3a2320');
  rect(x + 6, y - 5, 2, 1, color);
  rect(x + 7, y - 4, 1, 2, color);
  rect(x + 6, y - 2, 2, 1, color);
  if (!hot) return;
  for (let i = 0; i < 3; i++) rect(x + 2 + ((t + i * 5) % 12 < 6 ? 0 : 1), y - 9 - ((i * 3 + (t >> 1)) % 9), 1, 2, 'rgba(255,255,255,.35)');
}

/** A magnifying glass over one eye, which looks huge through it. */
function magnifier([x, y]: Point, [hx, hy]: Point, p: Pose, color: string) {
  line(x + 5, y + 5, hx, hy, 2, BRASS);
  for (const [dx, dy, w, h] of [[-4, -7, 9, 1], [-4, 6, 9, 1], [-7, -4, 1, 9], [6, -4, 1, 9], [-6, -6, 2, 2], [5, -6, 2, 2], [-6, 5, 2, 2], [5, 5, 2, 2]]) rect(x + dx, y + dy, w, h, BRASS);
  rect(x - 5, y - 5, 10, 11, '#dcefff');
  rect(x - 6, y - 4, 12, 9, '#dcefff');
  if (p.eyes === 'shut') return rect(x - 4, y, 8, 1, INK);
  const [ex, ey] = [x + p.look[0] * 2, y + p.look[1]];
  rect(ex - 3, ey - 3, 6, 7, color);
  rect(ex - 2, ey - 2, 4, 5, INK);
  rect(ex - 2, ey - 2, 2, 2, '#fff');
}

function confetti(t: number) {
  for (let i = 0; i < 26; i++) {
    const y = -6 - ((i * 17) % 40) * 0.5 + t * (1.5 + (i % 4) * 0.35);
    rect(22 + ((i * 37) % 140) + wave(t + i * 3, 16, 2), y, 2, t % 4 < 2 ? 2 : 1, [BRASS, GREEN, '#f2a0b8', SKIN[0], FUR[0]][i % 5]);
  }
}

function asleep(t: number) {
  rect(0, 0, W, H, 'rgba(8,9,20,.45)');
  for (let i = 0; i < 3; i++) { // z z Z
    const k = (t + i * 11) % 33;
    if (k > 29) continue;
    const s = 3 + (k >> 4);
    const [x, y] = [CX + 20 + (k >> 2) + i, 24 - (k >> 1)];
    rect(x, y, s + 1, 1, '#d5daf0');
    for (let j = 1; j < s; j++) rect(x + s - j, y + j, 1, 1, '#d5daf0');
    rect(x, y + s, s + 1, 1, '#d5daf0');
  }
}

/** Draw one frame of an agent at its desk. `t` counts frames since its mood began. */
export function drawDesk(ctx: Ctx, owner: Owner, mood: Mood, t: number) {
  c = ctx;
  c.clearRect(0, 0, W, H);
  const awake = mood !== 'held';
  const p = poseFor(mood, t);
  room(owner, t, awake);
  const body = (owner === 'claude' ? panda : octopus)(p, t);

  rect(36, DESK, 132, 3, '#a8734f');
  rect(36, DESK, 132, 1, '#c48c63');
  rect(36, DESK + 3, 132, 1, '#6f4836');
  rect(40, DESK + 4, 124, 12, '#7f553d');
  rect(40, DESK + 4, 124, 2, '#64412f');
  rect(134, DESK + 7, 26, 7, '#64412f');
  rect(145, DESK + 10, 4, 1, '#c48c63');
  rect(38, DESK + 16, 128, 1, 'rgba(0,0,0,.35)');
  monitor(owner, mood, t);
  deskProp(owner, awake);
  rect(CX - 9, DESK - 1, 24, 2, '#dfe3ea'); // keyboard
  for (let i = 0; i < 7; i++) rect(CX - 8 + i * 3, DESK - 1, 2, 1, mood === 'working' && (t * 3 + i * 5) % 7 < 1 ? SCREEN[owner][1] : '#8a9099');
  if (p.holds !== 'mug') mug(47, DESK + 1, t, awake);

  const [sx, sy] = body.shoulder;
  const [hx, hy] = [CX + p.right[0], p.right[1]];
  if (owner === 'agy' && mood === 'working') { // two more arms on the keys
    const tap = t % 4 < 2 ? 0 : 3;
    arm(CX - 13, sy + 2, CX - 13, 49 - tap, 3, SKIN[2], SKIN[0], -4);
    arm(CX + 13, sy + 2, CX + 18, 46 + tap, 3, SKIN[2], SKIN[0], 4);
  }
  if (p.holds === 'wrench') {
    line(hx, hy, hx + 3, hy - 6, 2, '#c3cad8');
    rect(hx + 1, hy - 9, 6, 3, '#c3cad8');
    rect(hx + 3, hy - 9, 2, 1, INK);
  }
  arm(CX - sx, sy, CX + p.left[0], p.left[1], body.width, body.arm, body.hand, p.cheer ? -3 : -5);
  if (p.holds === 'lens') magnifier(body.lens, [hx, hy], p, SCREEN[owner][0]);
  arm(CX + sx, sy, hx, hy, body.width, body.arm, body.hand, p.cheer ? 3 : 4);
  if (p.holds === 'mug') mug(hx - 1, hy + 2, t, true);
  if (p.ball) {
    rect(CX + p.ball[0] - 2, p.ball[1] - 2, 4, 4, BRASS);
    rect(CX + p.ball[0] - 1, p.ball[1] - 2, 1, 1, '#fff0c8');
  }
  if (p.hit) [[0, 0], [-3, -3], [2, -5], [-4, 2], [3, -1]].forEach(([dx, dy], i) => rect(106 + dx, 25 + dy - (t % 4), i ? 1 : 2, i ? 1 : 2, i % 2 ? '#fff3cf' : '#ffd060'));
  if (p.cheer) confetti(t);
  if (!awake) asleep(t);
}
