// Lets today's tests run under a Playwright from years ago. Changes the checkout of the trial, and nothing else.
import { readFileSync, writeFileSync } from 'node:fs';
const edit = (path, ...pairs) => { let text = readFileSync(path, 'utf8'); for (const [old, now] of pairs) { if (text.split(old).length !== 2) throw new Error(`${path}: ${old} is there ${text.split(old).length - 1} times`); text = text.replace(old, () => now); } writeFileSync(path, text); };
const config = readFileSync('playwright.config.ts', 'utf8'); const at = config.search(/^ {2}webServer:/m);
writeFileSync('playwright.config.ts', `${config.slice(0, at)}});\n`.replace("    locale: 'en-US',", "    headless: !process.env.HEADED,\n    locale: 'en-US',"));
edit('packages/e2e/src/test.ts', ["    async ({ context, baseURL }, use, testInfo) => {\n      const guard", "    async ({ context, baseURL }, use, testInfo) => {\n      beOlder(context);\n      const guard"]);
writeFileSync('packages/e2e/src/test.ts', `${readFileSync('packages/e2e/src/test.ts', 'utf8')}
/** What this Playwright does not have yet. */
function beOlder(context: any): void {
  const older = (page: any) => {
    const routes: unknown[] = []; const route = page.route.bind(page);
    page.route = (pattern: unknown, ...rest: unknown[]) => { routes.push(pattern); return route(pattern, ...rest); };
    page.unrouteAll ??= async () => { for (const pattern of routes.splice(0)) await page.unroute(pattern); };
    if (!('clock' in page)) Object.defineProperty(page, 'clock', { get: () => test.skip(true, 'This Playwright has no clock') });
    page.on('pageerror', (error: Error) => context.emit('weberror', { page: () => page, error: () => error }));
  };
  for (const page of context.pages()) older(page);
  context.on('page', older);
}
`);
// Its own page for looking at PDFs needs what pdf.js calls and this browser does not have.
if (!readFileSync('packages/e2e/src/looks.ts', 'utf8').includes('/stand-ins.js')) {
edit('packages/e2e/src/looks.ts', ["content: `import '/legacy/build/pdf.worker.mjs';", "content: `import '/stand-ins.js'; import '/legacy/build/pdf.worker.mjs';"],
  ["      const { pathname } = new URL(route.request().url());\n", "      const { pathname } = new URL(route.request().url());\n      if (pathname === '/stand-ins.js') return route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(readFileSync(join(import.meta.dirname, '../../pdf/src/standIns.ts'), 'utf8')) });\n"]);
writeFileSync('packages/e2e/src/looks.ts', `import { stripTypeScriptTypes } from 'node:module';\nimport { readFileSync } from 'node:fs';\n${readFileSync('packages/e2e/src/looks.ts', 'utf8').replace(/^import \{ readFileSync \} from 'node:fs';\n/m, '')}`);
}

// What is written differently in the tests today. Nothing here changes what they ask for.
import { readdirSync } from 'node:fs';
const specs = ['apps/web/e2e', ...readdirSync('tools').map((tool) => `tools/${tool}/e2e`)]
  .flatMap((folder) => { try { return readdirSync(folder).filter((name) => name.endsWith('.ts')).map((name) => `${folder}/${name}`); } catch { return []; } });
for (const path of [...specs, 'packages/e2e/src/site.ts', 'packages/e2e/src/translated.ts']) {
  const text = readFileSync(path, 'utf8');
  const now = text
    .replaceAll(", { tag: '@accessibility' }, ", ', ')
    .replaceAll('ControlOrMeta', 'Control')
    .replaceAll('.pressSequentially(', '.type(')
    .replaceAll('.filter({ visible: true })', ".locator('visible=true')");
  if (now !== text) writeFileSync(path, now);
}
// The script that puts the language in comes off again after the first page.
edit('packages/e2e/src/site.ts',
  ['    const script = await this.page.addInitScript((entries) => {\n', "    const turn = `trial-${Math.random()}`;\n    await this.page.addInitScript(([entries, turn]) => {\n      if (sessionStorage.getItem(turn)) return;\n"],
  ['    }, saved);\n', '    }, [saved, turn] as const);\n'],
  ['    await script.dispose();\n', "    await this.page.evaluate((turn) => sessionStorage.setItem(turn, '1'), turn);\n"]);
// `expect.extend` gives nothing back there, and does not know of names and descriptions.
edit('packages/e2e/src/expect.ts',
  ["import { expect as base } from '@playwright/test';\n", `import { expect as bare } from '@playwright/test';
const base = { extend: (matchers: any): any => { bare.extend(matchers); return bare; } };
async function accessible(self: any, locator: any, what: 'name' | 'description', wanted: any, options: any = {}) {
  let found = '';
  for (const end = Date.now() + (options.timeout ?? 5000); ; await new Promise((after) => setTimeout(after, 100))) {
    const root = await locator.elementHandle({ timeout: 5000 });
    found = ((await locator.page().accessibility.snapshot({ root, interestingOnly: false }))?.[what] ?? '').replace(/\\s+/g, ' ').trim();
    const pass = wanted instanceof RegExp ? wanted.test(found) : found === wanted;
    if (pass !== self.isNot || Date.now() > end) return { pass, message: () => \`Expected the \${what} \${self.isNot ? 'not ' : ''}to be \${wanted}, and it is "\${found}"\` };
  }
}
`],
  ['export const expect = base.extend({\n', `export const expect = base.extend({
  toHaveAccessibleName(locator: any, wanted: any, options: any) { return accessible(this, locator, 'name', wanted, options); },
  toHaveAccessibleDescription(locator: any, wanted: any, options: any) { return accessible(this, locator, 'description', wanted, options); },
`]);

// What the old client itself lacks: bytes on their way to the page and back, dropping files, scripts that come off again.
writeFileSync('packages/e2e/src/olderClient.ts', String.raw`
import { createRequire } from 'node:module';
const load = createRequire(process.cwd() + '/x.js');
const client = (name: string) => load(process.cwd() + '/node_modules/playwright-core/lib/client/' + name + '.js');
const KEY = '__bytes';
const packed = (value: any): any => {
  if (ArrayBuffer.isView(value)) {
    const kind = Buffer.isBuffer(value) ? 'Uint8Array' : value.constructor.name;
    return { [KEY]: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64'), kind };
  }
  if (Array.isArray(value)) return value.map(packed);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, packed(one)]));
  return value;
};
const opened = (value: any): any => {
  if (Array.isArray(value)) return value.map(opened);
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
  if (KEY in value) {
    const bytes = new Uint8Array(Buffer.from(value[KEY], 'base64'));
    return new (globalThis as any)[value.kind](bytes.buffer, 0, bytes.length / (globalThis as any)[value.kind].BYTES_PER_ELEMENT);
  }
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, opened(one)]));
};
const inPage = (run: unknown, isHandle: boolean) => Object.assign(() => {}, { toString: () => '(...all) => {'
  + 'const isPlain = (v) => v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;'
  + 'const open = (v) => { if (Array.isArray(v)) return v.map(open); if (!isPlain(v)) return v; if ("__bytes" in v) { const s = atob(v.__bytes); const b = new Uint8Array(s.length);'
  + ' for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new globalThis[v.kind](b.buffer); } return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x)])); };'
  + 'const pack = (v) => { if (ArrayBuffer.isView(v)) { const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));'
  + ' return { __bytes: btoa(s), kind: v.constructor.name }; } if (Array.isArray(v)) return v.map(pack); if (!isPlain(v)) return v; return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)])); };'
  + 'const answer = (' + String(run) + ')(...all.map(open));'
  + (isHandle ? 'return answer; }' : 'return answer && typeof answer.then === "function" ? answer.then(pack) : pack(answer); }') });
for (const owner of [client('frame').Frame, client('jsHandle').JSHandle, client('worker').Worker]) {
  for (const name of ['evaluate', 'evaluateHandle']) {
    const before = owner.prototype[name];
    owner.prototype[name] = async function (run: unknown, ...rest: unknown[]) {
      if (typeof run !== 'function') return before.call(this, run, ...rest);
      const answer = await before.call(this, inPage(run, name === 'evaluateHandle'), ...rest.map(packed));
      return name === 'evaluate' ? opened(answer) : answer;
    };
  }
}
const { Locator } = client('locator');
Locator.prototype.drop ??= async function (this: any, { files = [], data = {} }: any = {}, { position }: any = {}) {
  await this.scrollIntoViewIfNeeded();
  const list = [files].flat().map(({ name, mimeType, buffer }: any) => ({ name, type: mimeType ?? '', bytes: buffer }));
  const isTaken = await this.evaluate((element: Element, { list, data, position }: any) => {
    const transfer = new DataTransfer();
    for (const { name, type, bytes } of list) transfer.items.add(new File([bytes], name, { type }));
    for (const [type, text] of Object.entries(data)) transfer.setData(type, text as string);
    const { x, y, width, height } = element.getBoundingClientRect();
    const at = { clientX: x + (position?.x ?? width / 2), clientY: y + (position?.y ?? height / 2), bubbles: true, cancelable: true, composed: true, dataTransfer: transfer };
    element.dispatchEvent(new DragEvent('dragenter', at));
    const over = new DragEvent('dragover', at);
    element.dispatchEvent(over);
    element.dispatchEvent(new DragEvent(over.defaultPrevented ? 'drop' : 'dragleave', at));
    return over.defaultPrevented;
  }, { list, data, position });
  if (!isTaken) throw new Error('The target did not accept the drop');
};
for (const owner of [client('page').Page, client('browserContext').BrowserContext]) {
  const { addInitScript } = owner.prototype;
  owner.prototype.addInitScript = async function (...all: unknown[]) {
    await addInitScript.apply(this, all);
    return { dispose: async () => {} };
  };
}
/** Only the tests ask for this, never the site. */
export const forTests = () => {
  (Element.prototype as any).checkVisibility ??= function (this: Element, { checkOpacity, opacityProperty, checkVisibilityCSS, visibilityProperty }: any = {}) {
    if (this.getClientRects().length === 0 && getComputedStyle(this).display !== 'contents') return false;
    if ((checkVisibilityCSS || visibilityProperty) && getComputedStyle(this).visibility !== 'visible') return false;
    if (checkOpacity || opacityProperty) for (let one: Element | null = this; one; one = one.parentElement) if (getComputedStyle(one).opacity === '0') return false;
    return true;
  };
};
`);
edit('packages/e2e/src/test.ts', ['      beOlder(context);\n', '      beOlder(context);\n      await context.addInitScript(forTests);\n'],
  ["import { expect, test as base } from '@playwright/test';\n", "import { expect, test as base } from '@playwright/test';\nimport { forTests } from './olderClient.ts';\n"],
  ["    if (!('clock' in page))", "    Object.getPrototypeOf(page.locator('html')).ariaSnapshot ??= () => test.skip(true, 'This Playwright has no snapshots');\n    if (!('clock' in page))"]);
edit('packages/e2e/src/guard.ts', ["    context.on('console', (message) => {\n", "    context.on('console', (message) => {\n      if (message.type() === 'error') textOf(message).then((text) => console.log('CONSOLE', message.text().slice(0, 160), '|', message.args().length, '|', text.slice(0, 160)));\n"]);
