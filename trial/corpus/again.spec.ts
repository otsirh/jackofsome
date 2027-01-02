import { grain, jpeg, leaveRoom, test } from '@jackofsome/e2e';
// What holds on to the photos that were dropped, WHILE the page asks for room a second time: the first time did not help.
test('what holds the photos while the page asks again', async ({ page, site, browser }, { project }) => {
  test.setTimeout(300_000);
  await leaveRoom(page, 120_000, { elsewhere: false });
  await page.addInitScript(() => {
    let nth = 0; const Real = window.Blob; const seen = new WeakSet<Blob>();
    const keep = (file: Blob) => { if (!seen.has(file)) { seen.add(file); Object.assign(file, { nth: ['photo number', nth++].join(' ') }); } };
    const { get } = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
    Object.defineProperty(MessageEvent.prototype, 'data', { configurable: true, get() { const data = get!.call(this); if (data && Object.getPrototypeOf(data) === Object.prototype) for (const value of Object.values(data)) if (value instanceof Real) keep(value); return data; } });
    // A second request within a second and a half of the first: see `withRoom`.
    let last = -1e9; const { register } = FinalizationRegistry.prototype;
    FinalizationRegistry.prototype.register = function (this: any, what: any, held: any, ...rest: any[]) {
      if (typeof held === 'function' && Object.keys(what).length === 0) { const now = performance.now(); if (now - last < 1500) console.debug(`asks again after ${Math.round(now - last)} ms, at ${Math.round(now)}`); last = now; }
      return (register as any).call(this, what, held, ...rest);
    };
  });
  await site.open('/resize', { storage: { 'jackofsome:resize:form': JSON.stringify({ side: '300' }) } }); await site.give(jpeg('photo.jpg', 600, 400, grain, { quality: 0.9 })); const side = page.getByLabel('Longest side up to');
  const cdp = await page.context().newCDPSession(page);
  const noRoom = page.getByText('too large for this browser'); let failedAt = 0; let now = 300; const taken: { at: number; said: string; file: string }[] = []; let taking: Promise<void> = Promise.resolve();
  let pieces: string[] = []; cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => void pieces.push(chunk));
  page.on('console', (message) => { const said = message.text(); if (!said.startsWith('asks again')) return; const at = now; taking = taking.then(async () => { pieces = []; await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }); taken.push({ at, said, file: pieces.join('') }); }); });
  for (let n = 300; n > 288 && !failedAt; n--) { now = n; await side.fill(String(n)); await page.getByText(new RegExp(`^${n} × `)).or(noRoom).first().waitFor(); if (await noRoom.isVisible()) failedAt = n; }
  site.expectError(/noRoom/);
  await taking; console.log(`== ${project.name} ${browser.version()}: ${failedAt ? `no room at ${failedAt}` : 'all of them came'}; asked again ${taken.length} times: ${taken.map(({ at, said }) => `${at} (${said})`).join(', ')}`);
  for (const { at, file } of taken) { console.log(` -- at ${at}`);
  const { snapshot: { meta }, nodes, edges, strings } = JSON.parse(file) as { snapshot: { meta: { node_fields: string[]; edge_fields: string[]; node_types: string[][]; edge_types: string[][] } }; nodes: number[]; edges: number[]; strings: string[] };
  const N = meta.node_fields.length; const E = meta.edge_fields.length; const [NAME, COUNT] = [meta.node_fields.indexOf('name'), meta.node_fields.indexOf('edge_count')];
  const total = nodes.length / N; const starts = new Int32Array(total + 1);
  for (let n = 0; n < total; n++) starts[n + 1] = starts[n]! + nodes[n * N + COUNT]!;
  const nameOf = (n: number) => strings[nodes[n * N + NAME]!]!.replaceAll(/\s+/g, ' ').slice(0, 50); const edgeOf = (e: number) => { const type = meta.edge_types[0]![edges[e * E]!]!; const what = edges[e * E + 1]!; return type === 'element' || type === 'hidden' ? `[${what}]` : strings[what]!.slice(0, 40); };
  // The way from the roots, leaving out what is named, so that a second and a third way are found too.
  const waysTo = (target: number, without: Set<number>) => {
    const parent = new Int32Array(total).fill(-1); const by = new Int32Array(total).fill(-1); const open = [0]; parent[0] = 0;
    for (let at = 0; at < open.length; at++) { const n = open[at]!; for (let e = starts[n]!; e < starts[n + 1]!; e++) { if (meta.edge_types[0]![edges[e * E]!] === 'weak') continue; const to = edges[e * E + 2]! / N; if (parent[to] !== -1 || without.has(to)) continue; parent[to] = n; by[to] = e; open.push(to); if (to === target) { const way: string[] = []; const nodesOn: number[] = []; for (let it = to; it !== 0 && way.length < 24; it = parent[it]!) { way.push(`${nameOf(parent[it]!)}.${edgeOf(by[it]!)}`); nodesOn.push(parent[it]!); } return { way, nodesOn }; } } }
    return null;
  };
  for (let n = 1; n < total; n++) {
    if (nameOf(n) !== 'Blob') continue; let mark = '';
    for (let e = starts[n]!; e < starts[n + 1]!; e++) if (edgeOf(e) === 'nth') mark = nameOf(edges[e * E + 2]! / N);
    if (!mark) continue;
    const without = new Set<number>();
    for (let t = 0; t < 3; t++) { const found = waysTo(n, without); if (!found) break; console.log(`  ${mark}, way ${t + 1}: ${found.way.join(' <- ')}`); if (found.nodesOn[1] === undefined) break; without.add(found.nodesOn[0]!); }
  }
  }
});
