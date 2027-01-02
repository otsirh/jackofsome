import { grain, jpeg, test } from '@jackofsome/e2e';
// Which way of asking for memory makes the browser let go of the photos that the page has dropped, and what it does then.
const lines: string[] = [];
test.use({
  launchOptions: async ({ launchOptions }, use) => use({
    ...launchOptions, args: [...(launchOptions.args ?? []), '--js-flags=--trace-gc', '--no-sandbox'],
    logger: { isEnabled: (name) => name.startsWith('browser'), log: (_, __, message) => void lines.push(String(message)) },
  }),
});
type Way = { times: number; count: number; each: number; apart?: boolean; until?: boolean; wait?: number; small?: boolean };
const WAYS: Record<string, Way | null> = {
  '8 x 16 MB at once, 1 s': { times: 6, count: 8, each: 2 ** 24, wait: 1000 },
  '8 x 16 MB at once, 20 ms until it has looked': { times: 10, count: 8, each: 2 ** 24, until: true },
  '8 x 16 MB, each in a task of its own, 1 s': { times: 6, count: 8, each: 2 ** 24, apart: true, wait: 1000 },
  '32 x 16 MB at once, 1 s': { times: 4, count: 32, each: 2 ** 24, wait: 1000 },
  '128 x 16 MB at once, 1 s': { times: 3, count: 128, each: 2 ** 24, wait: 1000 },
  '8 x 256 MB at once, 1 s': { times: 3, count: 8, each: 2 ** 28, wait: 1000 },
  'small things, 100 MB, 1 s': { times: 4, count: 100, each: 1e5, small: true, wait: 1000 },
  'by DevTools': null,
};
for (const [name, way] of Object.entries(WAYS)) test(name, async ({ page, site, browser }, { project }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const made: { ref: WeakRef<Blob>; how: string; size: number }[] = []; Object.assign(window, { made });
    const Real = window.Blob; const seen = new WeakSet<Blob>();
    const keep = (file: Blob | null, how: string) => { if (file && !seen.has(file)) { seen.add(file); made.push({ ref: new WeakRef(file), how, size: file.size }); } };
    const { get } = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
    Object.defineProperty(MessageEvent.prototype, 'data', { configurable: true, get() { const data = get!.call(this); if (data && Object.getPrototypeOf(data) === Object.prototype) for (const value of Object.values(data)) if (value instanceof Real) keep(value, 'from a worker'); return data; } });
  });
  type Here = { made: { ref: WeakRef<Blob>; how: string; size: number }[] };
  const alive = () => page.evaluate(() => { const { made } = window as unknown as Here; return `of ${made.length}: ${made.flatMap(({ ref }, at) => (ref.deref() ? [at] : [])).join(' ')}`; });
  const ask = (way: Way) => page.evaluate(async ({ count, each, apart, until, wait, small }) => {
    const gone: { at?: number } = {}; const all = window as unknown as { seen?: FinalizationRegistry<() => void>; kept?: unknown }; all.seen ??= new FinalizationRegistry<() => void>((then) => then()); const from = performance.now();
    (() => all.seen!.register({}, () => void (gone.at = Math.round(performance.now() - from))))();
    await new Promise((done) => setTimeout(done));
    for (let n = 0; n < count; n++) { if (small) all.kept = Array.from({ length: each }, (_, at) => ({ at })); else new ArrayBuffer(each); if (apart) await new Promise((done) => setTimeout(done)); }
    all.kept = undefined; const took = Math.round(performance.now() - from);
    if (until) while (gone.at === undefined && performance.now() - from < 3000) await new Promise((done) => setTimeout(done, 20));
    if (wait) await new Promise((done) => setTimeout(done, wait));
    return `asked in ${took} ms, looked after ${gone.at ?? 'NEVER'}`;
  }, way);
  await site.open('/resize'); await site.give(jpeg('photo.jpg', 600, 400, grain, { quality: 0.9 })); const side = page.getByLabel('Longest side up to');
  for (let n = 300; n > 288; n--) { await side.fill(String(n)); await page.getByText(new RegExp(`^${n} × `)).waitFor(); }
  const trace = () => { const all = lines.splice(0).filter((line) => /Mark-Compact|Scavenge|Minor/.test(line)).map((line) => line.replace(/^.*?\d+ ms: /, '').slice(0, 170)); return all.length > 4 ? [...all.slice(0, 2), `… ${all.length - 4} more …`, ...all.slice(-2)] : all; };
  console.log(`== ${project.name} ${browser.version()}: ${name}\n  at first ${await alive()}`); for (const line of trace()) console.log(`        ${line}`);
  for (let n = 0; n < (way?.times ?? 2); n++) {
    let said = '';
    if (way) said = await ask(way); else { const cdp = await page.context().newCDPSession(page); await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(300); }
    console.log(`  ${n + 1}: ${said} -> alive ${await alive()}`); for (const line of trace()) console.log(`        ${line}`);
  }
});
