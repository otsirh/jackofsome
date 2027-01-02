// Opens a page in the real Safari of this Mac and of every simulator that this Xcode has, and prints what the page says.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const { FILES, PAGE, PORT = 8123, ONLY = '.' } = process.env;
const files = Object.fromEntries(FILES.split(':').flatMap((folder) => readdirSync(folder, { recursive: true }).map(String).filter((name) => /\.(hei[cf]|jpe?g)$/i.test(name)).map((name) => [name, join(folder, name)])));
const done = new Map();
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  if (url.pathname === '/list') return void response.end(JSON.stringify(Object.keys(files)));
  if (url.pathname.startsWith('/file/')) return void response.end(readFileSync(files[decodeURIComponent(url.pathname.slice(6))]));
  if (url.pathname === '/say') { let text = ''; request.on('data', (part) => (text += part)).on('end', () => { const from = url.searchParams.get('from'); console.log(`SAF ${from} | ${text}`); if (text === 'DONE') done.get(from)?.(); response.end(); }); return; }
  response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(readFileSync(PAGE));
});
await new Promise((ready) => server.listen(PORT, ready));
const wait = (from, seconds) => new Promise((resolve) => { const timer = setTimeout(() => { console.log(`SAF ${from} | TOO LONG`); resolve(); }, seconds * 1000); done.set(from, () => { clearTimeout(timer); resolve(); }); });
const run = (...args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (process.env.SERVE) await wait('here', Number(process.env.SERVE)), process.exit(0);
if (new RegExp(ONLY).test('mac')) try {
  run('sudo', 'safaridriver', '--enable');
  const driver = spawn('safaridriver', ['-p', '4455'], { stdio: 'ignore' }); await pause(2000);
  const ask = async (path, body) => (await (await fetch(`http://localhost:4455${path}`, { method: body ? 'POST' : 'DELETE', body: body && JSON.stringify(body) })).json()).value;
  const session = await ask('/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  const from = `mac-${session.capabilities?.browserVersion}`; console.log(`SAF ${from} | session ${session.sessionId ? 'is there' : JSON.stringify(session).slice(0, 300)}`);
  const over = wait(from, 240); await ask(`/session/${session.sessionId}/url`, { url: `http://localhost:${PORT}/?from=${from}` }); await over;
  await ask(`/session/${session.sessionId}`); driver.kill();
} catch (error) { console.log(`SAF mac | FAILS ${String(error.stderr || error).slice(0, 400)}`); }
const { runtimes } = JSON.parse(run('xcrun', 'simctl', 'list', 'runtimes', '-j'));
for (const runtime of runtimes.filter(({ isAvailable, name }) => isAvailable && name.startsWith('iOS') && new RegExp(ONLY).test(name))) {
  const from = `${runtime.name} ${runtime.buildversion}`.replaceAll(' ', '-');
  try {
    const type = runtime.supportedDeviceTypes.find(({ name }) => /^iPhone 1[67] Pro$/.test(name)) ?? runtime.supportedDeviceTypes.find(({ name }) => /^iPhone/.test(name));
    const device = run('xcrun', 'simctl', 'create', 'look', type.identifier, runtime.identifier).trim(); const start = Date.now();
    run('xcrun', 'simctl', 'boot', device); run('xcrun', 'simctl', 'bootstatus', device, '-b');
    console.log(`SAF ${from} | ${type.name} is up after ${Math.round((Date.now() - start) / 1000)} s`);
    const over = wait(from, 240);
    for (let n = 1; n <= 5; n++) try { run('xcrun', 'simctl', 'openurl', device, `http://localhost:${PORT}/?from=${from}`); break; } catch (error) { console.log(`SAF ${from} | not opened yet: ${String(error.stderr).slice(0, 100)}`); await pause(8000); }
    await over; run('xcrun', 'simctl', 'shutdown', device); run('xcrun', 'simctl', 'delete', device);
  } catch (error) { console.log(`SAF ${from} | FAILS ${String(error.stderr || error).slice(0, 400)}`); }
}
server.close(); console.log('SAF ALL DONE'); process.exit(0);
