import { beforeEach, expect, test, vi } from 'vitest';

let keepSite: typeof import('../src/keepSite.ts').keepSite;
/** The worker that answers for the page, once there is one. */
let controller: { postMessage: (language: string) => void } | null;
let told: string[];
const register = vi.fn(async (_address: string) => {});
/** Runs what waits for this, in the page or in its `navigator.serviceWorker`. */
let happens: (event: string) => void;

/** A page that is still loading, in a browser with all that it takes. */
beforeEach(async () => {
  const waiting = new Map<string, () => void>();
  happens = (event) => waiting.get(event)?.();
  const addEventListener = (event: string, listener: () => void) => waiting.set(event, listener);
  told = [];
  controller = null;
  register.mockReset().mockResolvedValue();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.stubEnv('KEEPS_SITE', 'true');
  vi.stubGlobal('navigator', { serviceWorker: { register, addEventListener, get controller() { return controller; } } });
  vi.stubGlobal('document', { readyState: 'interactive' });
  vi.stubGlobal('addEventListener', addEventListener);
  vi.resetModules();
  ({ keepSite } = await import('../src/keepSite.ts'));
});

const worker = () => ({ postMessage: (language: string) => told.push(language) });

test('the worker is started once the page has loaded, and told the language when it takes over', () => {
  keepSite('bg');
  expect(register).not.toHaveBeenCalled();
  happens('load');
  expect(register).toHaveBeenCalledExactlyOnceWith('/service-worker.js');
  expect(told).toEqual([]);

  controller = worker();
  happens('controllerchange');
  expect(told).toEqual(['bg']);
  // It is chosen on the page. Every tool that is opened says it again.
  keepSite('hi');
  keepSite('hi');
  expect(told).toEqual(['bg', 'hi', 'hi']);
  // After a deploy a new one takes over, which has not heard anything yet.
  happens('controllerchange');
  expect(told.at(-1)).toBe('hi');
  expect(register).toHaveBeenCalledOnce();
});

test('on a later visit the worker that is there hears of it when the page has loaded, and not before', () => {
  controller = worker();
  keepSite('bg');
  expect(told).toEqual([]);
  happens('load');
  expect(told).toEqual(['bg']);
});

test('a page that has long been loaded does not wait for that', () => {
  vi.stubGlobal('document', { readyState: 'complete' });
  keepSite('en');
  expect(register).toHaveBeenCalledOnce();
});

test.each([
  ['the browser is told to save data', () => Object.assign(navigator, { connection: { saveData: true } })],
  ['the browser has no such workers', () => vi.stubGlobal('navigator', {})],
  ['this is development, or the worker is retired', () => vi.stubEnv('KEEPS_SITE', '')],
])('nothing is fetched and nothing breaks if %s', (_, make) => {
  make();
  controller = worker();
  keepSite('en');
  happens('load');
  keepSite('bg');
  expect(register).not.toHaveBeenCalled();
  expect(told).toEqual([]);
});

const insecure = () => new DOMException('The operation is insecure.', 'SecurityError');

test.each([
  ['lets the page store nothing', () => Promise.reject(insecure())],
  ['says so at once', () => { throw insecure(); }],
  // An extension may put such a one there.
  ['has something of its own there, which gives back nothing', (() => {}) as unknown as () => Promise<void>],
])('a browser that %s is no reason for an error, before the page has loaded and after that', async (_, answer) => {
  register.mockImplementation(answer);
  keepSite('en');
  happens('load');
  expect(register).toHaveBeenCalledOnce();

  // Then it starts where the tool is being shown, which would break with it.
  vi.stubGlobal('document', { readyState: 'complete' });
  vi.resetModules();
  const anew = await import('../src/keepSite.ts');
  anew.keepSite('en');
  expect(register).toHaveBeenCalledTimes(2);
  // Vitest fails a test that leaves an error behind which nobody has caught.
  await new Promise((resolve) => setTimeout(resolve));
});
