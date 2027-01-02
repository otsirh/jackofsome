import { expect, grain, jpeg, leaveRoom, test } from '@jackofsome/e2e';
import { readFileSync, writeFileSync } from 'node:fs';
// When the browser looks for what nobody has any more, and what it finds, where a photo had no room at last.
test('when it looks', async ({ page, site, browser }, info) => {
  const { project, repeatEachIndex } = info;
  test.setTimeout(120_000);
  await leaveRoom(page, 120_000, { elsewhere: false });
  await page.addInitScript(() => {
    let nth = 0; const Real = window.Blob; const seen = new WeakSet<Blob>(); const gone = new FinalizationRegistry<string>((what) => void performance.mark(`gone ${what}`));
    const keep = (file: Blob, how: string) => { if (seen.has(file)) return; seen.add(file); const what = `${how} ${nth++} of ${file.size}`; performance.mark(`made ${what}`); gone.register(file, what); };
    const { get } = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
    Object.defineProperty(MessageEvent.prototype, 'data', { configurable: true, get() { const data = get!.call(this); if (data && Object.getPrototypeOf(data) === Object.prototype) for (const value of Object.values(data)) if (value instanceof Real) keep(value, 'photo'); return data; } });
    for (const name of ['Blob', 'File'] as const) Object.assign(window, { [name]: new Proxy(window[name], { construct(target, given, self) { const file = Reflect.construct(target, given, self === (window as any)[name] ? target : self) as Blob; keep(file, 'made here'); return file; } }) });
    let asked = 0; const Buffer = window.ArrayBuffer;
    Object.assign(window, { ArrayBuffer: new Proxy(Buffer, { construct(target, given) { if (given[0] === 2 ** 24 && asked++ % 8 === 0) performance.mark('ask'); return new target(...(given as [number])); } }) });
    const { register } = FinalizationRegistry.prototype;
    FinalizationRegistry.prototype.register = function (this: any, what: any, held: any, ...rest: any[]) {
      if (typeof held === 'function' && Object.keys(what).length === 0) { const then = held; held = () => { performance.mark('looked'); then(); }; performance.mark('begins to ask'); }
      return (register as any).call(this, what, held, ...rest);
    };
  });
  await site.open('/resize', { storage: { 'jackofsome:resize:form': JSON.stringify({ side: '300' }) } });
  const path = info.outputPath('trace.json');
  await browser.startTracing(page, { path, categories: ['v8', 'devtools.timeline', 'disabled-by-default-v8.gc', 'blink.user_timing'] });
  await site.give(jpeg('photo.jpg', 600, 400, grain, { quality: 0.9 })); const side = page.getByLabel('Longest side up to');
  let failedAt = 0;
  for (let n = 300; n > 288 && !failedAt; n--) { await side.fill(String(n)); await page.evaluate((n) => void performance.mark(`asked for ${n}`), n); await expect(page.getByText(`${n} × ${Math.round((n * 2) / 3)}`)).toBeVisible({ timeout: 7000 }).catch(() => { failedAt = n; }); }
  await page.evaluate(() => void performance.mark('over'));
  await browser.stopTracing();
  const { traceEvents } = JSON.parse(readFileSync(path, 'utf8')) as { traceEvents: { name: string; cat: string; ph: string; ts: number; dur?: number; pid: number; tid: number; args: any }[] }; writeFileSync(path, '{}');
  const marks = traceEvents.filter(({ cat, name }) => cat.includes('blink.user_timing') && /^(made|gone|ask|looked|begins|over|asked for)/.test(name)); const pid = marks[0]!.pid; const tid = marks[0]!.tid;
  const names = new Map<string, number>(); const gcs = traceEvents.filter((event) => event.pid === pid && event.tid === tid && /GC/.test(event.name) && (event.ph === 'X' || event.ph === 'B' || event.ph === 'I'));
  for (const { name } of gcs) names.set(name, (names.get(name) ?? 0) + 1);
  const alive = new Map<string, number>(); for (const { name, ts } of marks) { if (name.startsWith('made ')) alive.set(name.slice(5), ts); if (name.startsWith('gone ')) alive.delete(name.slice(5)); }
  console.log(`== ${project.name} ${browser.version()} ${repeatEachIndex}: ${failedAt ? `NO ROOM at ${failedAt}` : 'all came'}; alive: ${[...alive.keys()].join(', ')}`);
  if (!failedAt && repeatEachIndex > 0) return;
  const end = marks.findLast(({ name }) => name === 'over')!.ts; const from = Math.min(...marks.filter(({ name }) => name.startsWith('asked for')).map(({ ts }) => ts));
  const SHOWN = /^(MajorGC|MinorGC|V8\.GCIncrementalMarking|V8\.GCIncrementalMarkingStart|V8\.GCFinalizeMC|V8\.GCFinalizeMCReduceMemory|V8\.GCCompactor|V8\.GC_MC_INCREMENTAL_START|V8\.GC_MC_CLEAR_JS_WEAK_REFERENCES|V8\.GC_MC_CLEAR_WEAK_REFERENCES_JS_WEAK_REFERENCES|V8\.GC_MC_SWEEP|V8\.GCPhantomHandleCallback|V8\.GC_MC_EPILOGUE)$/;
  const all = [...marks, ...gcs.filter(({ name }) => SHOWN.test(name))].sort((a, b) => a.ts - b.ts); const lines: string[] = [];
  for (const { name, ts, dur, args, cat } of all) { const isMark = cat.includes('blink.user_timing'); lines.push(`${((ts - from) / 1000).toFixed(1).padStart(9)} ${isMark ? name : `      ${name} ${dur ? `${(dur / 1000).toFixed(1)} ms` : ''} ${JSON.stringify(args).slice(0, 160)}`}`); }
  console.log(lines.join('\n')); console.log(`   names: ${[...names].map(([name, count]) => `${name}×${count}`).join(' ').slice(0, 1500)}; ${((end - from) / 1000).toFixed(0)} ms in all`);
});
