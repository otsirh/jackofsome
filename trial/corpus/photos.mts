// Photos of signatures, made up by a program of my own, through the site's way to take the paper away, before (REV) and now. How much ink is gone, and how much of the rest is left.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const ROOT = process.env.ROOT!, REV = process.env.REV!, SEEDS = Number(process.env.SEEDS ?? 4), ONLY = process.env.ONLY, OUT = process.env.OUT!, SAVE = process.env.SAVE;
const { createServer } = await import(`${ROOT}/node_modules/vite/dist/node/index.js`);
const { createCanvas } = await import(`${ROOT}/node_modules/@napi-rs/canvas/index.js`);
const sharp = (await import('node:module')).createRequire(`${ROOT}/package.json`)('sharp');
const SRC = `${ROOT}/tools/pdf-sign/src/signature/`;
async function engine(rev?: string) {
  const old = { name: 'old', enforce: 'pre', load: (id: string) => (rev && id.startsWith(SRC) ? execFileSync('git', ['show', `${rev}:${id.slice(ROOT.length + 1).split('?')[0]}`], { cwd: ROOT, encoding: 'utf8' }) : undefined) };
  const server = await createServer({ root: ROOT, configFile: false, appType: 'custom', logLevel: 'error', cacheDir: `${process.env.TMPDIR}/vite-photos`, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, plugins: [old] });
  const { paperToTransparent } = await server.ssrLoadModule('/tools/pdf-sign/src/signature/image.ts');
  return { run: paperToTransparent as (image: ImageData) => void, close: () => server.close() };
}
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
type Rand = () => number;
/** Soft noise: a few waves in all directions. */
const waves = (rand: Rand, count: number, longest: number, shortest: number) => {
  const all = Array.from({ length: count }, () => { const angle = rand() * Math.PI * 2, length = shortest + rand() * (longest - shortest); return [Math.cos(angle) / length * 6.28, Math.sin(angle) / length * 6.28, rand() * 6.28] as const; });
  return (x: number, y: number) => all.reduce((sum, [a, b, c]) => sum + Math.sin(a * x + b * y + c), 0) / Math.sqrt(count);
};
const W = 1400, H = 1050;
type Pen = { width: number; color: [number, number, number]; faint?: number };
const PENS: Record<string, Pen> = { ballpoint: { width: 5, color: [38, 52, 130] }, thin: { width: 3, color: [50, 60, 120] }, gel: { width: 8, color: [20, 20, 24] }, pencil: { width: 5, color: [112, 112, 116] }, fountain: { width: 9, color: [24, 40, 110] }, marker: { width: 22, color: [25, 25, 28] } };
/** A name as somebody writes it: loops that go on to the right, with a flourish under it. */
function write(canvas: any, rand: Rand, pen: Pen, box: [number, number, number, number]) {
  const context = canvas.getContext('2d'); const [x, y, w, h] = box;
  context.lineCap = context.lineJoin = 'round'; context.strokeStyle = '#000'; context.lineWidth = pen.width;
  const points: [number, number][] = []; const letters = 7 + Math.floor(rand() * 5);
  for (let i = 0; i <= letters * 24; i++) { const t = i / (letters * 24); const a = i / 24 * Math.PI * 2; const tall = i % 72 < 24 ? 1 : 0.45 + 0.2 * Math.sin(i); points.push([x + w * (0.04 + 0.86 * t) + Math.cos(a) * w * 0.035, y + h * 0.55 - Math.sin(a) * h * 0.32 * tall + h * 0.1 * Math.sin(t * 5)]); }
  context.beginPath(); points.forEach(([px, py], i) => (i ? context.lineTo(px, py) : context.moveTo(px, py))); context.stroke();
  context.beginPath(); context.moveTo(x + w * 0.95, y + h * 0.7); context.bezierCurveTo(x + w * 0.6, y + h * 1.0, x + w * 0.3, y + h * 0.9, x + w * (0.05 + rand() * 0.2), y + h * 0.85); context.stroke();
}
const between = (from: number, to: number, at: number) => Math.min(1, Math.max(0, (at - from) / (to - from)));
type Shade = (x: number, y: number) => number;
interface Scene { light?: (rand: Rand) => Shade; paper?: [number, number, number]; prints?: (context: any) => void; table?: 'wood' | 'dark' | 'white' | 'green'; part?: number; isSmall?: boolean; tint?: boolean; thumb?: [number, number, number]; over?: (rand: Rand) => (x: number, y: number) => number[] | null; pens?: Record<string, Pen>; at?: [number, number]; countsPrint?: boolean }
const shadowOf = (rand: Rand, depth: number, soft: number): Shade => { const a = rand() * 6.28, c = (rand() - 0.5) * 300; const wave = waves(rand, 3, 1600, 700); return (x, y) => 1 - depth * between(-soft, soft, Math.cos(a) * (x - W / 2) + Math.sin(a) * (y - H / 2) + c + 60 * wave(x, y)); };
const hand = (rand: Rand, depth: number, soft: number): Shade => { const cx = W * (0.3 + 0.4 * rand()), cy = H * (0.9 + 0.2 * rand()), r = 420 + 160 * rand(); const wave = waves(rand, 4, 700, 250); return (x, y) => 1 - depth * (1 - between(r - soft, r + soft, Math.hypot(x - cx, (y - cy) * 1.2) + 50 * wave(x, y))); };
const lamp = (rand: Rand, depth: number): Shade => { const cx = W * (rand() * 1.6 - 0.3), cy = H * (rand() * 1.6 - 0.3); const far = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x! - cx, y! - cy))); return (x, y) => 1 - depth * (Math.hypot(x - cx, y - cy) / far) ** 1.5; };
const lines = (gap: number, squares: boolean, color: string, width = 2) => (context: any) => { context.strokeStyle = color; context.lineWidth = width; for (let y = gap; y < H; y += gap) { context.beginPath(); context.moveTo(0, y); context.lineTo(W, y + 8); context.stroke(); } if (squares) for (let x = gap; x < W; x += gap) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x - 8, H); context.stroke(); } };
/** A long thing that comes in from a side: how deep a place is in it, and how far across it. It ends in a tip, or round. */
const lying = (rand: Rand, thick: number, paint: (across: number, along: number, x: number, y: number) => number[], { reach = 0.35, tip = 0, side = Math.floor(rand() * 3) } = {}) => {
  const askew = (rand() - 0.5) * 1.1, far = H * (reach + 0.15 * rand()); const [tx, ty] = side === 2 ? [W * (0.2 + 0.6 * rand()), H - far] : [side ? W - far : far, H * (0.15 + 0.7 * rand())];
  const way = (side === 2 ? Math.PI / 2 : side ? 0 : Math.PI) + askew; const [ux, uy] = [Math.cos(way), Math.sin(way)];
  return (x: number, y: number): number[] | null => { const along = (x - tx) * ux + (y - ty) * uy, across = (x - tx) * uy - (y - ty) * ux;
    const half = tip ? thick * between(-tip * 0.1, tip, along) : thick; const inside = along < 0 && !tip ? thick - Math.hypot(along, across) : half - Math.abs(across); return inside > 0 && (along > -thick) ? paint(across / thick, along, x, y) : null; };
};
/** A pen with a light along it. */
const penBody = (color: [number, number, number], shine: number) => (rand: Rand) => lying(rand, 55 + 18 * rand(), (across) => color.map((one) => Math.min(255, one * (1 - 0.35 * across * across) + shine * Math.exp(-(((across + 0.35) / 0.13) ** 2)))), { tip: 150 });
const fingers = (rand: Rand) => { const all = [0, 1, 2, 3].map((n) => ({ x: W * 0.22 + n * 190 + 20 * rand(), y: H * (0.84 - 0.05 * Math.sin(n)), r: 78 })); return (x: number, y: number) => { for (const { x: fx, y: fy, r } of all) { const inside = r - Math.hypot(x - fx, Math.min(0, y - fy)); if (inside > 0) return [210, 160, 128].map((one) => one * (0.6 + 0.4 * between(0, 50, inside))); } return null; }; };
const text = (context: any) => { context.fillStyle = 'rgba(38,38,40,1)'; context.font = '27px "DejaVu Sans", Arial, sans-serif'; const words = 'the undersigned agrees to the terms of this contract and confirms that all given above is true'.split(' '); for (let row = 0; row < 24; row++) { if (row > 7 && row < 17) continue; let line = ''; for (let n = 0; line.length < 62; n++) line += `${words[(row * 5 + n) % words.length]} `; context.fillText(line, 110, 60 + row * 42); } context.fillRect(260, 715, 880, 3); };
const BRUSHES: Record<string, Pen> = { 'brush blue': { width: 60, color: [32, 52, 140] }, 'brush black': { width: 90, color: [22, 22, 26] }, 'brush red': { width: 60, color: [200, 40, 40] }, 'marker brown': { width: 30, color: [120, 76, 50] }, 'marker light': { width: 30, color: [92, 128, 205] }, 'ballpoint': { width: 5, color: [38, 52, 130] } };
const SCENES: Record<string, Scene> = {
  'NEW pen lying, black': { over: penBody([34, 34, 37], 90) }, 'NEW pen lying, blue': { over: penBody([38, 78, 170], 110) }, 'NEW pen lying, metal': { over: penBody([150, 150, 156], 100) }, 'NEW pen lying, white': { over: penBody([226, 226, 226], 30) }, 'NEW pencil lying, yellow': { over: penBody([232, 176, 60], 40) },
  'NEW sleeve, blue': { over: (rand) => { const weave = waves(rand, 6, 14, 5); return lying(rand, 250, (_, __, x, y) => [58, 74, 112].map((one) => one * (1 + 0.12 * weave(x, y)))); } },
  'NEW sleeve, striped': { over: (rand) => lying(rand, 250, (across) => (Math.floor(across * 9 + 40) % 2 ? [225, 228, 235] : [60, 84, 150])) },
  'NEW two thumbs': { thumb: [205, 155, 122], over: (rand) => lying(rand, 95, (across) => [198, 150, 116].map((one) => one * (1 - 0.35 * across * across)), { reach: 0.14, side: 0 }) },
  'NEW four fingers': { over: fingers }, 'NEW thumb and hard shadow': { thumb: [205, 155, 122], light: (rand) => hand(rand, 0.5, 10) },
  'NEW form': { prints: text, countsPrint: true }, 'NEW form, thumb': { prints: text, countsPrint: true, thumb: [205, 155, 122] }, 'NEW form, hard shadow': { prints: text, countsPrint: true, light: (rand) => hand(rand, 0.5, 10) },
  'NEW pink paper, thumb': { paper: [248, 205, 208], thumb: [205, 155, 122] }, 'NEW green paper, thumb': { paper: [205, 228, 196], thumb: [205, 155, 122] }, 'NEW yellow paper, thumb': { paper: [252, 234, 150], thumb: [205, 155, 122] }, 'NEW yellow paper, dark thumb': { paper: [252, 234, 150], thumb: [96, 63, 48] },
  'NEW cut off at the side': { at: [0.36, 0], pens: { ...BRUSHES } }, 'NEW cut off below': { at: [0, 0.38], pens: { ...BRUSHES } }, 'NEW cut off, lamp': { at: [0.36, 0], pens: { ...BRUSHES }, light: (rand) => lamp(rand, 0.35) }, 'NEW brush': { pens: { ...BRUSHES } },
  'NEW green table': { table: 'green' }, 'NEW green table, thumb': { table: 'green', thumb: [205, 155, 122] }, 'NEW dark table, thumb': { table: 'dark', thumb: [205, 155, 122] }, 'NEW wood table, thumb': { table: 'wood', thumb: [205, 155, 122] },
  'even': {}, 'even, cream': { paper: [240, 226, 196] }, 'even, recycled': { paper: [196, 192, 184] }, 'even, dim': { light: () => () => 0.55 },
  'lamp, weak': { light: (rand) => lamp(rand, 0.25) }, 'lamp, strong': { light: (rand) => lamp(rand, 0.5) }, 'lamp, tinted': { light: (rand) => lamp(rand, 0.4), tint: true },
  'shadow, soft': { light: (rand) => shadowOf(rand, 0.45, 90) }, 'shadow, hard': { light: (rand) => shadowOf(rand, 0.5, 8) }, 'shadow, deep': { light: (rand) => shadowOf(rand, 0.68, 40) },
  'hand, soft': { light: (rand) => hand(rand, 0.45, 70) }, 'hand, hard': { light: (rand) => hand(rand, 0.5, 10) },
  'two shadows': { light: (rand) => { const one = shadowOf(rand, 0.35, 60), other = hand(rand, 0.35, 30); return (x, y) => one(x, y) * other(x, y); } },
  'crumpled': { light: (rand) => { const wave = waves(rand, 9, 420, 120); return (x, y) => 0.88 + 0.07 * wave(x, y); } },
  'fold': { light: (rand) => { const at = W * (0.35 + 0.3 * rand()); return (x) => (x < at ? 1 : 0.8) - 0.18 * Math.exp(-(((x - at) / 7) ** 2)); } },
  'vignette': { light: () => (x, y) => 1 - 1.3 * ((x / W - 0.5) ** 2 + (y / H - 0.5) ** 2) },
  'table, wood': { table: 'wood' }, 'table, dark': { table: 'dark' }, 'table, white': { table: 'white' }, 'table and shadow': { table: 'wood', light: (rand) => shadowOf(rand, 0.45, 60) }, 'small sheet on dark': { table: 'dark', part: 0.45 },
  // The other hand holds the sheet, and its thumb is in the photo.
  'thumb, light': { thumb: [228, 180, 150] }, 'thumb, tan': { thumb: [186, 132, 98] }, 'thumb, dark': { thumb: [96, 63, 48] }, 'thumb and shadow': { thumb: [205, 155, 122], light: (rand) => shadowOf(rand, 0.4, 60) }, 'thumb and lamp': { thumb: [205, 155, 122], light: (rand) => lamp(rand, 0.4) },
};
const PRINTS: Record<string, Scene['prints']> = { 'ruled': lines(70, false, 'rgba(120,150,210,.55)'), 'squared': lines(42, true, 'rgba(130,160,210,.5)') };

async function photo(scene: Scene, pen: Pen, prints: Scene['prints'] | undefined, seed: number) {
  const rand = random(seed); const light = scene.light?.(rand) ?? (() => 1); const paper = scene.paper ?? [238, 236, 230];
  const part = scene.part ?? 0.82; const angle = (rand() - 0.5) * 0.16; const [cx, cy] = [W / 2, H / 2];
  const onSheet = (x: number, y: number) => { const dx = Math.cos(angle) * (x - cx) + Math.sin(angle) * (y - cy), dy = -Math.sin(angle) * (x - cx) + Math.cos(angle) * (y - cy); return Math.min(W * part / 2 - Math.abs(dx), H * part / 2 - Math.abs(dy)); };
  const ink = createCanvas(W, H); const size = (scene.table ? part * 0.62 : 0.5 + 0.25 * rand()); const [bw, bh] = [W * size, H * size * 0.42];
  write(ink, rand, { ...pen, width: pen.width * (scene.part ? 0.7 : 1) }, [cx - bw / 2 + (rand() - 0.5) * 60 + W * (scene.at?.[0] ?? 0), cy - bh / 2 + (rand() - 0.5) * 80 + H * (scene.at?.[1] ?? 0), bw, bh]);
  const print = createCanvas(W, H); (prints ?? scene.prints)?.(print.getContext('2d')); const over = scene.over?.(rand);
  const [inks, printed] = [ink, print].map((canvas) => canvas.getContext('2d').getImageData(0, 0, W, H).data);
  // A capsule that comes in from the left, the right or from below, a little askew: where it ends, its direction and how thick it is.
  const side = Math.floor(rand() * 3), thick = H * (0.07 + 0.04 * rand()), reach = H * (0.12 + 0.14 * rand()), askew = (rand() - 0.5) * 0.9;
  const [tx, ty] = side === 2 ? [W * (0.2 + 0.6 * rand()), H - reach] : [side ? W - reach : reach, H * (0.2 + 0.6 * rand())]; const way = (side === 2 ? Math.PI / 2 : side ? 0 : Math.PI) + askew; const [ux, uy] = [Math.cos(way), Math.sin(way)];
  const inThumb = (x: number, y: number) => { const along = Math.max(0, (x - tx) * ux + (y - ty) * uy); return thick - Math.hypot(x - tx - along * ux, y - ty - along * uy); };
  const grainWave = waves(rand, 5, 900, 300), paperWave = waves(rand, 8, 9, 3);
  const raw = Buffer.alloc(W * H * 3); const isInk = new Uint8Array(W * H);
  for (let y = 0, at = 0; y < H; y++) for (let x = 0; x < W; x++, at++) {
    const shade = light(x, y); const edge = scene.table ? onSheet(x, y) : 99; let color: number[];
    if (edge < 0) {
      const grain = scene.table === 'wood' ? 1 + 0.16 * Math.sin(y / 7 + 2.4 * grainWave(x, y)) + 0.07 * Math.sin(y / 2.3 + grainWave(y, x)) : 1;
      const base = scene.table === 'wood' ? [158, 112, 72] : scene.table === 'dark' ? [52, 50, 50] : scene.table === 'green' ? [62, 112, 84] : [212, 206, 200]; const near = edge > -9 ? 0.72 : 1;
      color = base.map((one) => one * grain * near);
    } else {
      const a = inks![at * 4 + 3]! / 255, p = printed![at * 4 + 3]! / 255; if (a > 0.5 || (scene.countsPrint && p > 0.5)) isInk[at] = 1;
      color = paper.map((one, c) => { const sheet = one * (1 + 0.006 * paperWave(x, y)) * (1 - p) + printed![at * 4 + c]! * p; return sheet * (1 - a) + pen.color[c]! * a; });
    }
    if (scene.thumb) {
      const inside = inThumb(x, y), cover = between(-1, 1, inside); const close = Math.exp(-Math.max(0, -inside) / 14) * 0.45;
      const nail = Math.hypot((x - tx) * ux + (y - ty) * uy + thick * 0.25, ((x - tx) * uy - (y - ty) * ux) * 1.15) < thick * 0.52; const round = 0.62 + 0.38 * between(0, thick * 0.8, inside);
      const skin = scene.thumb.map((one, c) => (nail ? one * 0.82 + [235, 205, 195][c]! * 0.18 : one) * round * (1 + 0.02 * grainWave(x * 3, y * 3)));
      color = color.map((one, c) => one * (1 - close) * (1 - cover) + skin[c]! * cover); if (cover > 0.5) isInk[at] = 0;
    }
    const thing = over?.(x, y); if (thing) { color = thing; isInk[at] = 0; }
    for (let c = 0; c < 3; c++) raw[at * 3 + c] = Math.max(0, Math.min(255, Math.round(color[c]! * shade * (scene.tint ? [1, 0.86 + 0.14 * shade, 0.62 + 0.38 * shade][c]! : 1) + (rand() + rand() + rand() - 1.5) * 9)));
  }
  // As a phone does it: a little out of focus, and packed as a JPEG.
  const jpeg = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).blur(1.1).jpeg({ quality: 82 }).toBuffer();
  const { data } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), isInk, jpeg };
}
function compare(data: Uint8ClampedArray, isInk: Uint8Array) {
  let [ink, gone, left] = [0, 0, 0];
  const near = (x: number, y: number, by: number, value: number) => { for (const [a, b] of [[0, 0], [by, 0], [-by, 0], [0, by], [0, -by], [by, by], [-by, -by], [by, -by], [-by, by]]) { const px = x + a!, py = y + b!; if (px < 0 || py < 0 || px >= W || py >= H) continue; if (isInk[py * W + px] === value) return true; } return false; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const at = y * W + x; const alpha = data[at * 4 + 3]!; if (isInk[at] && !near(x, y, 1, 0)) { ink++; if (alpha < 60) gone++; } else if (!isInk[at] && alpha >= 24 && !near(x, y, 4, 1)) left++; }
  return { gone: gone / Math.max(1, ink), left: left / Math.max(1, isInk.reduce((sum, one) => sum + one, 0)) };
}
const engines = { before: await engine(REV), now: await engine() };
const results: { key: string; seed: number; before: string; now: string }[] = []; const rows: string[] = []; const times = { before: 0, now: 0, count: 0 };
const grade = ({ gone, left }: { gone: number; left: number }) => (gone < 0.03 && left < 0.03 ? 'right' : gone < 0.1 && left < 0.15 ? 'nearly' : gone > 0.5 ? 'gone' : left > 0.15 ? 'dirty' : 'torn');
let group = 0; const [PART, PARTS] = (process.env.PART ?? '0/1').split('/').map(Number);
for (const [name, scene] of Object.entries(SCENES)) for (const [printName, prints] of [['', undefined], ...(scene.table || name.startsWith('NEW') ? [] : Object.entries(PRINTS))] as [string, Scene['prints'] | undefined][]) {
  if (ONLY && !`${name}/${printName}`.match(ONLY)) continue;
  if (group++ % PARTS! !== PART) continue;
  const counts = { before: {} as Record<string, number>, now: {} as Record<string, number> }; const worse: string[] = [];
  for (const [penName, pen] of Object.entries(scene.pens ?? PENS)) for (let seed = 1; seed <= SEEDS; seed++) {
    const { data, isInk, jpeg } = await photo(scene, pen, prints, seed * 7919 + penName.length * 31);
    const found: Record<string, string> = {}; const numbers: Record<string, string> = {};
    for (const which of ['before', 'now'] as const) {
      const image = { data: new Uint8ClampedArray(data), width: W, height: H } as unknown as ImageData; const start = performance.now(); engines[which].run(image); times[which] += performance.now() - start;
      const result = compare(image.data as never, isInk); found[which] = grade(result); numbers[which] = `${(result.gone * 100).toFixed(0)}/${(result.left * 100).toFixed(0)}`; counts[which][found[which]!] = (counts[which][found[which]!] ?? 0) + 1;
      if (SAVE && `${name}/${printName}/${penName}/${seed}`.match(SAVE)) { const file = `${OUT}/${`${name} ${printName} ${penName} ${seed} ${which}`.replaceAll(/[ ,]+/g, '-')}`; await sharp(Buffer.from(image.data.buffer), { raw: { width: W, height: H, channels: 4 } }).flatten({ background: '#ffffff' }).resize(460).png().toFile(`${file}.png`); if (which === 'now') await sharp(jpeg).resize(460).png().toFile(`${file.replace(/-now$/, '-photo')}.png`); }
    }
    times.count++;
    const rank = ['right', 'nearly', 'torn', 'dirty', 'gone']; if (rank.indexOf(found.now!) > rank.indexOf(found.before!)) worse.push(`${penName}${seed} ${numbers.before} → ${numbers.now}`);
  }
  const say = (all: Record<string, number>) => ['right', 'nearly', 'torn', 'dirty', 'gone'].filter((one) => all[one]).map((one) => `${all[one]} ${one}`).join(', ');
  console.log(`${`${name}${printName ? ` + ${printName}` : ''}`.padEnd(30)} before: ${say(counts.before).padEnd(40)} now: ${say(counts.now).padEnd(36)}${worse.length ? ` WORSE: ${worse.join('; ')}` : ''}`);
}
console.log(`time of one: before ${(times.before / times.count).toFixed(0)} ms, now ${(times.now / times.count).toFixed(0)} ms`);
await engines.before.close(); await engines.now.close(); process.exit(0);
