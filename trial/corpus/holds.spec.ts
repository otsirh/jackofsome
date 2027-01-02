import { grain, jpeg, test } from '@jackofsome/e2e';
// Which of the photos that the page has made and dropped are still there, and what holds them.
test('what holds the photos', async ({ page, site }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const made: { ref: WeakRef<Blob>; how: string; size: number }[] = []; const open = new Map<string, number>(); Object.assign(window, { made, open });
    const Real = window.Blob; const seen = new WeakSet<Blob>();
    const keep = (file: Blob | null, how: string) => { if (file && !seen.has(file)) { seen.add(file); made.push({ ref: new WeakRef(file), how, size: file.size }); } };
    Object.assign(window, { Blob: new Proxy(Real, { construct(target, given, self) { const file = Reflect.construct(target, given, self) as Blob; keep(file, 'new Blob'); return file; } }) });
    const { toBlob } = HTMLCanvasElement.prototype; HTMLCanvasElement.prototype.toBlob = function (give, ...rest) { toBlob.call(this, (file) => { keep(file, 'toBlob'); give(file); }, ...rest); };
    const { get } = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
    Object.defineProperty(MessageEvent.prototype, 'data', { configurable: true, get() { const data = get!.call(this); if (data && Object.getPrototypeOf(data) === Object.prototype) for (const value of Object.values(data)) if (value instanceof Real) keep(value, 'from a worker'); return data; } });
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (file) => { const address = createObjectURL.call(URL, file); open.set(address, (file as Blob).size); return address; };
    URL.revokeObjectURL = (address) => { open.delete(address); revokeObjectURL.call(URL, address); };
  });
  type Here = { made: { ref: WeakRef<Blob>; how: string; size: number }[]; open: Map<string, number> };
  const alive = () => page.evaluate(() => { const { made, open } = window as unknown as Here; return `${made.length} made, alive: ${made.flatMap(({ ref, how, size }, at) => (ref.deref() ? [`${at} ${how} ${size}`] : [])).join(', ')}; addresses: ${[...open.values()].join(', ')}`; });
  const ask = () => page.evaluate(async () => { for (let asked = 0; asked < 2 ** 27;) asked += new ArrayBuffer(2 ** 24).byteLength; await new Promise((done) => setTimeout(done, 1000)); });
  await site.open('/resize'); await site.give(jpeg('photo.jpg', 600, 400, grain, { quality: 0.9 })); const side = page.getByLabel('Longest side up to');
  for (let n = 300; n > 288; n--) { await side.fill(String(n)); await page.getByText(new RegExp(`^${n} × `)).waitFor(); }
  console.log(`  at first: ${await alive()}`);
  for (let n = 0; n < 3; n++) { await ask(); console.log(`  asked ${n + 1} times: ${await alive()}`); }
  const cdp = await page.context().newCDPSession(page); await cdp.send('HeapProfiler.enable');
  for (let n = 0; n < 2; n++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(500); console.log(`  collected ${n + 1} times: ${await alive()}`); }
  const pieces: string[] = []; cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => void pieces.push(chunk)); await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  const { snapshot: { meta }, nodes, edges, strings } = JSON.parse(pieces.join('')) as { snapshot: { meta: { node_fields: string[]; edge_fields: string[]; node_types: string[][]; edge_types: string[][] } }; nodes: number[]; edges: number[]; strings: string[] };
  const N = meta.node_fields.length; const E = meta.edge_fields.length; const [NAME, COUNT] = [meta.node_fields.indexOf('name'), meta.node_fields.indexOf('edge_count')];
  const total = nodes.length / N; const parent = new Int32Array(total).fill(-1); const by = new Int32Array(total).fill(-1); const starts = new Int32Array(total + 1);
  for (let n = 0; n < total; n++) starts[n + 1] = starts[n]! + nodes[n * N + COUNT]!;
  const open = [0]; parent[0] = 0;
  for (let at = 0; at < open.length; at++) { const n = open[at]!; for (let e = starts[n]!; e < starts[n + 1]!; e++) { if (meta.edge_types[0]![edges[e * E]!] === 'weak') continue; const to = edges[e * E + 2]! / N; if (parent[to] !== -1) continue; parent[to] = n; by[to] = e; open.push(to); } }
  const nameOf = (n: number) => strings[nodes[n * N + NAME]!]!.slice(0, 60); const edgeOf = (e: number) => { const type = meta.edge_types[0]![edges[e * E]!]!; const what = edges[e * E + 1]!; return type === 'element' || type === 'hidden' ? `[${what}]` : strings[what]!.slice(0, 40); };
  let told = 0;
  for (let n = 1; n < total && told < 14; n++) if (nameOf(n) === 'Blob' && parent[n] !== -1) { const way: string[] = []; for (let at = n; at !== 0 && way.length < 14; at = parent[at]!) way.push(`${nameOf(parent[at]!)}.${edgeOf(by[at]!)}`); console.log(`  Blob held by ${way.join(' <- ')}`); told++; }
});
