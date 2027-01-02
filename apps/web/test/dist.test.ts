/**
 * Looks at the finished site as a browser gets it: builds it into a folder of its own and asks for its files from
 * the very code that answers for them at Cloudflare. That runs here, without a network.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Script } from 'node:vm';
import { brotliCompressSync, constants } from 'node:zlib';
import { create, type Font } from '@cantoo/fontkit';
import { likeCloudflare, readConfig } from '@jackofsome/e2e/cloudflare';
import { ageStyle, OLDEST } from '@jackofsome/e2e/old-browser';
import { LANGS, type Localized } from '@jackofsome/kit';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import english from '../src/locales/en.ts';
import config from '../vite.config.ts';
import { waiting } from '../waiting.ts';
import { REFUSED } from './refused.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const SITE = 'https://jackofsome.com';
const YEAR = 'public, max-age=31536000, immutable';

const tools = globSync('tools/*/manifest.ts', { cwd: ROOT }).map((file) => file.split(/[\\/]/)[1]!);
const pages = ['/', ...tools.map((id) => `/${id}`)];

const dist = mkdtempSync(join(tmpdir(), 'jackofsome-dist-'));
const cloudflare = likeCloudflare(dist);

beforeAll(async () => {
  // In a process of its own, because under the NODE_ENV of the tests it would be the development version of React.
  const vite = [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'warn'];
  await promisify(execFile)(process.execPath, vite, { cwd: join(ROOT, 'apps/web'), env: { ...process.env, NODE_ENV: 'production' } });
  await cloudflare.listen();
}, 120_000);

afterAll(async () => {
  await cloudflare.close();
  rmSync(dist, { recursive: true, force: true });
});

const ask = (address: string) => cloudflare.fetch(address, { redirect: 'manual' });

/** What a page says while no script has run yet. */
async function read(address: string) {
  const html = await (await ask(address)).text();
  const find = (pattern: RegExp) => pattern.exec(html)?.[1];
  return {
    html,
    title: find(/<title>(.*?)<\/title>/),
    canonical: find(/<link rel="canonical" href="(.*?)"/),
    script: find(/<script type="module"[^>]* src="([^"]+)"/),
    noscript: find(/<noscript>(.*?)<\/noscript>/s),
    meta: (name: string) => find(new RegExp(`<meta (?:name|property)="${name}" content="(.*?)"`)),
  };
}

test.each(pages)('%s says what it is before any script has run', async (address) => {
  const about: { name: Localized<string>; description: Localized<string> } | null = address === '/' ? null : await import(pathToFileURL(join(ROOT, 'tools', address, 'about.ts')).href);
  const page = await read(address);
  expect((await ask(address)).status).toBe(200);
  // The same title that the scripts give it for whoever reads the site in English, as search engines do.
  expect(page.title).toBe(about ? `${about.name.en} · jackofsome` : 'jackofsome');
  expect(page.meta('description')).toBe(`${about ? about.description.en : `${english.headline}.`} ${english.lead}`);
  expect(page.html).toContain('<html lang="en">');
  expect(page.noscript).toContain(page.meta('description'));
  expect(page.noscript).toContain('JavaScript');

  expect(page.canonical).toBe(SITE + address);
  expect(page.meta('og:url')).toBe(page.canonical);
  expect(page.meta('og:title')).toBe(about ? about.name.en : 'jackofsome');
  expect(page.meta('og:description')).toBe(page.meta('description'));
  // Whoever is sent a link sees the picture, and it is asked for by its full address.
  const picture = page.meta('og:image')!;
  expect(new URL(picture).origin).toBe(SITE);
  expect((await cloudflare.fetch(picture)).headers.get('Content-Type')).toBe('image/png');
  expect(page.meta('robots')).toBeUndefined();
});

test.each([...pages, '/nothing'])('%s starts as every other page does', async (address) => {
  const page = await read(address);
  // By this script the site finds out whether there is a new version of it.
  expect(page.script).toMatch(/^\/assets\/index-/);
  expect(page.script).toBe((await read('/')).script);
  // Cloudflare does not say how the page is written, and a browser looks for that only in the first 1024 bytes.
  expect(Buffer.from(page.html).subarray(0, 1024).toString()).toContain('<meta charset="utf-8"');
  expect(page.html).toContain('<meta http-equiv="Content-Security-Policy"');
});

/** What a script imports as it starts, by what stands in the script itself and not by what the build says of it. */
function importsOf(script: string): string[] {
  const code = readFileSync(join(dist, 'assets', script), 'utf8');
  return [...code.matchAll(/\b(?:from|import)"\.\/([\w.-]+\.js)"/g)].map(([, imported]) => imported!);
}

/** A script, what it imports, what that imports, and so on. */
function withImports(script: string, found = new Set<string>()): Set<string> {
  if (found.has(script)) return found;
  found.add(script);
  for (const imported of importsOf(script)) withImports(imported, found);
  return found;
}

/** The files that a page asks for before any script has run. It names a script of its tool twice: for Safari, and for the others. */
async function namedBy(address: string): Promise<string[]> {
  const { html, script } = await read(address);
  const links = html.matchAll(/<link rel="(?:modulepreload|preload|stylesheet)"[^>]* href="([^"]+)"/g);
  return [script!, ...new Set([...links].map(([, file]) => file!))];
}

test.each([...pages, '/nothing'])('%s names all that its own tool starts with, and nothing of another one', async (address) => {
  const files = readdirSync(join(dist, 'assets'));
  const start = basename((await read('/')).script!);
  const needed = [...withImports(start), files.find((file) => /^index-.*\.css$/.test(file))!];
  if (tools.includes(address.slice(1))) {
    const [, component] = /import\('\.\/src\/(\w+)\.tsx'\)/.exec(readFileSync(join(ROOT, 'tools', address, 'manifest.ts'), 'utf8'))!;
    const [script, style] = ['js', 'css'].map((type) => files.find((file) => file.startsWith(`${component}-`) && file.endsWith(type))!);
    needed.push(style!, ...withImports(script!));
  }
  const named = await namedBy(address);
  expect(named.toSorted()).toEqual([...new Set(needed)].map((file) => `/assets/${file}`).toSorted());
  // Whoever is on a slow connection should see the frame of the page first, so what the site starts with comes before the rest.
  expect(named.slice(0, 3).map((file) => basename(file))).toEqual([start, expect.stringMatching(/^rolldown-runtime-/), expect.stringMatching(/^index-.*\.css$/)]);
});

test('whatever starts later names all that it needs, and each script after those that it imports', () => {
  const scripts = readdirSync(join(dist, 'assets')).filter((file) => file.endsWith('.js'));
  let parts = 0;
  for (const script of scripts) {
    const code = readFileSync(join(dist, 'assets', script), 'utf8');
    // The build writes the names into a list at the start of the script, and their numbers beside every `import()`.
    const names = JSON.parse(/__vite__mapDeps=.*?\(m\.f=(\[[^\]]*\])/.exec(code)?.[1] ?? '[]') as string[];
    for (const [, part, numbers] of code.matchAll(/\bimport\([`"']\.\/([\w.-]+\.js)[`"']\)(?:\.then\([^)]*\)+)?,(?:__vite__mapDeps\((\[[\d,]*\])\)|\[\]|void 0)/g)) {
      const named = (JSON.parse(numbers ?? '[]') as number[]).map((number) => basename(names[number]!));
      // Whoever asks for the part is here, and with it all that it imports itself.
      const here = withImports(script);
      const needed = [...withImports(part!)].filter((file) => !here.has(file));
      expect(needed.filter((file) => !named.includes(file)), `${script} starts ${part}`).toEqual([]);
      expect(named.filter((file, place) => file.endsWith('.js') && importsOf(file).some((other) => named.indexOf(other) > place)), `${script} starts ${part}`).toEqual([]);
      parts++;
    }
  }
  // The texts of the shell, of what all tools share and of each tool, in every language, and the tools themselves.
  expect(parts).toBeGreaterThan(Object.keys(LANGS).length * (tools.length + 2) + tools.length);
});

const scriptsIn = () => readdirSync(join(dist, 'assets')).filter((file) => file.endsWith('.js'));
const codeOf = (files: Iterable<string>) => Array.from(files, (file) => readFileSync(join(dist, 'assets', file), 'utf8')).join('\n');
/** All the code that is there as soon as this part is. */
const startOf = (name: string) => codeOf(withImports(scriptsIn().find((file) => file.startsWith(`${name}-`))!));

test('what pdf-pages cuts fonts and scans with comes only for a file from which a page is left out', () => {
  // Something that the code for fonts says, and the code for scans, and something from pdf.js, which comes with that.
  const SAYS = ['This font says two things of a code', 'JBIG2Globals', 'paintImageXObject'];
  for (const words of SAYS) expect(codeOf(scriptsIn()), words).toContain(words);
  for (const part of ['PdfPagesTool', 'assemble']) for (const words of SAYS) expect(startOf(part).includes(words), `${part}: ${words}`).toBe(false);
});

test('what pdf-pages takes along for screen readers comes only once a new file is made, and with no other tool', () => {
  // An entry of an element that no other code knows, and not pdf.js either.
  const WORD = 'PhoneticAlphabet';
  expect(scriptsIn().filter((file) => codeOf([file]).includes(WORD))).toEqual([expect.stringMatching(/^assemble-/)]);
  expect(startOf('PdfPagesTool').includes(WORD)).toBe(false);
});

test.each(['/nothing', '/nothing/here', '/pdf-sign/nothing', '/assets/none.js', '/assets/', '/tool-assets/pdf/none.wasm', '/_headers'])(
  '%s does not exist, and the answer says so',
  async (address) => {
    expect((await ask(address)).status).toBe(404);
    const page = await read(address);
    expect(page.title).toBe('jackofsome');
    expect(page.noscript).toContain(english.notFound);
    expect(page.meta('robots')).toBe('noindex');
    // It is not a page of the site that somebody could be sent to.
    expect(page.canonical).toBeUndefined();
    expect(page.meta('og:url')).toBeUndefined();
  },
);

test.each([['/pdf-sign/', '/pdf-sign'], ['/pdf-sign.html', '/pdf-sign'], ['/index.html', '/']])('%s leads to %s', async (address, target) => {
  const answer = await ask(address);
  expect([301, 302, 307, 308]).toContain(answer.status);
  expect(answer.headers.get('Location')).toBe(target);
});

test('every answer says what a browser may do with it', async () => {
  const script = (await read('/')).script!;
  for (const address of [...pages, script, '/service-worker.js', '/icon.svg', '/nothing']) {
    const { headers } = await ask(address);
    expect(headers.get('Content-Security-Policy'), address).toMatch(/^default-src 'self'; .*; frame-ancestors 'none'$/);
    expect(headers.get('Strict-Transport-Security'), address).toBe('max-age=31536000');
    expect(headers.get('X-Content-Type-Options'), address).toBe('nosniff');
    expect(headers.get('Referrer-Policy'), address).toBe('no-referrer');
    expect(headers.get('Cross-Origin-Opener-Policy'), address).toBe('same-origin');
    expect(headers.get('Cross-Origin-Resource-Policy'), address).toBe('same-origin');
    // These names and no others: whoever adds one has to know that Brave takes it without a warning on every page.
    expect(headers.get('Permissions-Policy'), address).toBe(REFUSED.map((name) => `${name}=()`).join(', '));
  }
});

test('a file that is named after its content is kept for a year', async () => {
  const files = readdirSync(join(dist, 'assets'));
  // One after another, because the server does not take hundreds of connections at once. On a busy computer that takes
  // a while, so this test may take longer than the others.
  for (const file of files) {
    const answer = await cloudflare.fetch(`/assets/${file}`, { method: 'HEAD' });
    expect(answer.status, file).toBe(200);
    expect(answer.headers.get('Cache-Control'), file).toBe(YEAR);
  }
}, 90_000);

test('a file that is not there is asked for again', async () => {
  // While a new version of the site goes out, somebody may get its page and not yet its files. Chromium keeps an answer
  // for as long as it is told, also a 404 and through a reload, so a year would lock that person out. Only texts may have
  // one, because the site asks past what the browser has kept of them (see `apps/web/e2e/lost-files.spec.ts`).
  const script = (await read('/')).script!;
  for (const address of [script.replace(/-[\w-]{8}\.js$/, '-00000000.js'), '/tool-assets/00000000/pdf/wasm/openjpeg.wasm']) {
    const answer = await ask(address);
    expect(answer.status, address).toBe(404);
    expect(answer.headers.get('Cache-Control'), address).toBe('public, max-age=0, must-revalidate');
  }
});

test('a page is asked for every time', async () => {
  for (const address of [...pages, '/service-worker.js', '/licenses.txt', '/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/icon.svg', '/favicon.ico']) {
    const answer = await ask(address);
    expect(answer.status, address).toBe(200);
    expect(answer.headers.get('Cache-Control'), address).toBe('public, max-age=0, must-revalidate');
  }
});

test('the static files of the tools are where the code asks for them, and are kept for a year', async () => {
  const code = globSync('assets/*.js', { cwd: dist }).map((file) => readFileSync(join(dist, file), 'utf8')).join('\n');
  const [base, ...others] = new Set(code.match(/tool-assets\/\w*/g));
  expect(others).toEqual([]);
  // The name changes with the files. Otherwise a page from before a deploy would get the new ones for its old code.
  expect(base).toMatch(/^tool-assets\/[0-9a-f]{8}$/);
  expect(readdirSync(join(dist, 'tool-assets'))).toEqual([base!.split('/')[1]]);
  for (const file of ['pdf/wasm/openjpeg.wasm', 'pdf/cmaps/78-H.bcmap', 'pdf/standard_fonts/FoxitFixed.pfb']) {
    const answer = await ask(`/${base}/${file}`);
    expect(answer.status, file).toBe(200);
    expect(answer.headers.get('Cache-Control'), file).toBe(YEAR);
  }
});

test('search engines are told of every page', async () => {
  const robots = await (await ask('/robots.txt')).text();
  expect(robots).not.toContain('Disallow');
  const sitemap = /^Sitemap: (.*)$/m.exec(robots)![1]!;
  const listed = [...(await (await cloudflare.fetch(sitemap)).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address);
  expect(listed.sort()).toEqual(pages.map((address) => SITE + address).sort());
  // The address that is written into the pages is the one they are deployed to.
  expect(readConfig().routes.map((route: { pattern: string }) => `https://${route.pattern}`)).toEqual([SITE]);
});

test('the site has icons for every place that asks for one', async () => {
  const pictureAt = async (address: string) => Buffer.from(await (await ask(address)).arrayBuffer());
  const { html } = await read('/pdf-sign');
  const linked = [...html.matchAll(/<link rel="(icon|apple-touch-icon|manifest)"[^>]* href="(.*?)"/g)].map(([, use, address]) => `${use} ${address}`);
  expect(linked.sort()).toEqual(['apple-touch-icon /icon-512.png', 'icon /favicon.ico', 'icon /icon.svg', 'manifest /manifest.webmanifest']);

  const answer = await ask('/manifest.webmanifest');
  expect(answer.headers.get('Content-Type')).toBe('application/manifest+json');
  const manifest = JSON.parse(await answer.text());
  expect((await ask(manifest.start_url)).status).toBe(200);
  for (const { src, type, sizes } of manifest.icons) {
    const { format, width } = await sharp(await pictureAt(`/${src}`)).metadata();
    expect(type).toContain(format);
    if (sizes !== 'any') expect(sizes).toBe(`${width}x${width}`);
  }

  // A phone cuts this one into its own shape, so nothing of it may be see-through.
  expect((await sharp(await pictureAt('/icon-512.png')).stats()).isOpaque).toBe(true);
  // Browsers ask for this one without being told of it: a table of contents, and behind it a picture.
  const old = await pictureAt('/favicon.ico');
  expect([...old.subarray(0, 8)]).toEqual([0, 0, 1, 0, 1, 0, 32, 32]);
  expect(old.readUInt32LE(14) + old.readUInt32LE(18)).toBe(old.length);
  expect(await sharp(old.subarray(old.readUInt32LE(18))).metadata()).toMatchObject({ format: 'png', width: 32, height: 32 });
});

test('the browser colours what is around the page like the page', async () => {
  const { html } = await read('/');
  const [, light, dark] = /--bg: light-dark\((#\w+), (#\w+)\)/.exec(readFileSync(join(ROOT, 'packages/kit/src/tokens.css'), 'utf8'))!;
  expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light}"`);
  expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark}"`);
  const manifest = JSON.parse(await (await ask('/manifest.webmanifest')).text());
  expect([manifest.background_color, manifest.theme_color]).toEqual([light, light]);
});

test('Dark Reader leaves every page alone, or it would turn black letters light on the white page of a PDF', async () => {
  for (const address of [...pages, '/nothing']) expect((await read(address)).html, address).toMatch(/<head>.*<meta name="darkreader-lock".*<\/head>/s);
});

test('a page that stays empty can say so in every language', async () => {
  expect(Object.keys(waiting)).toEqual(Object.keys(LANGS));
  for (const address of [...pages, '/nothing']) {
    const { html } = await read(address);
    for (const text of Object.values(waiting)) expect(html).toContain(text);
  }
});

test('the site says whose work it holds, and under which licenses', async () => {
  const answer = await ask('/licenses.txt');
  expect(answer.status).toBe(200);
  // Without this a browser may show some of the names wrong, such as "Björn Ottosson".
  expect(answer.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  const list = await answer.text();
  const installed = (name: string) => JSON.parse(readFileSync(join(ROOT, 'node_modules', name, 'package.json'), 'utf8'));
  // Everything that the site's own code asks for.
  const needed = globSync('{apps/web,packages/{image,kit,pdf},tools/*}/package.json', { cwd: ROOT }).flatMap((file) =>
    Object.keys(JSON.parse(readFileSync(join(ROOT, file), 'utf8')).dependencies ?? {}).filter((name) => !name.startsWith('@jackofsome/')),
  );
  expect(needed).toEqual(expect.arrayContaining(['react', 'pdfjs-dist', 'libheif-js', '@fontsource-variable/golos-text']));
  for (const name of needed) expect(list).toContain(`\n${name} ${installed(name).version} (`);
  // The licenses that have to be there from the first word to the last.
  for (const file of [
    'pdfjs-dist/LICENSE', 'pdfjs-dist/standard_fonts/LICENSE_LIBERATION', 'pdfjs-dist/wasm/LICENSE_QUICKJS', 'pdfjs-dist/wasm/LICENSE_PDFJS_QUICKJS',
    'libheif-js/libheif-wasm/LICENSE', '@fontsource-variable/golos-text/LICENSE',
  ]) {
    expect(list, file).toContain(readFileSync(join(ROOT, 'node_modules', file), 'utf8').trim());
  }
  // The package promises to have the first two numbers of the library in it. About libde265 it says nothing.
  const [major, minor] = installed('libheif-js').version.split('.');
  expect(list).toMatch(new RegExp(`with libheif ${major}\\.${minor}\\.\\d+ and libde265 \\d+\\.\\d+\\.\\d+\\.\n`));
});

test('every font in the site is in the list of licenses, by the notice that it carries inside', async () => {
  // A font and its license do not always write the same thing alike: the years, the marks, "Name" and "Names".
  const plain = (text: string) => text.replaceAll(/copyright|\(c\)|\bnames?\b|[\d©&,.'"-]/gi, '').replaceAll(/\s+/g, ' ').trim();
  const list = plain(await (await ask('/licenses.txt')).text());
  const fonts = globSync('**/*.{ttf,woff2}', { cwd: dist });
  expect(fonts.length).toBeGreaterThan(10);
  for (const file of fonts) expect(list, file).toContain(plain((create(readFileSync(join(dist, file))) as Font).copyright!));
});

test('the files that the list of licenses names are there, just as they came', async () => {
  const list = await (await ask('/licenses.txt')).text();
  const named = [...list.matchAll(/(?:tool-)?assets\/\S*\*\S*\.\w+/g)].map(([pattern]) => pattern);
  expect(named).toEqual(['assets/libheif-*.wasm', 'assets/heic.worker-*.js', 'tool-assets/*/pdf/standard_fonts/LiberationSans-*.ttf']);
  const [library, script, fonts] = named.map((pattern) => globSync(pattern, { cwd: dist }));
  expect([library!.length, script!.length, fonts!.length]).toEqual([1, 1, 4]);
  // That nothing was changed in them is what the list says, and what the LGPL asks about first.
  const packages = join(ROOT, 'node_modules');
  expect(readFileSync(join(dist, library![0]!)).equals(readFileSync(join(packages, 'libheif-js/libheif-wasm/libheif.wasm')))).toBe(true);
  for (const font of fonts!) expect(readFileSync(join(dist, font)).equals(readFileSync(join(packages, 'pdfjs-dist/standard_fonts', basename(font))))).toBe(true);
});

/** What the service worker says is in the build, and who needs it before asking for it: `all`, or those who read a language. */
async function readWorker() {
  const code = await (await ask('/service-worker.js')).text();
  const list: { files: Record<string, [checksum: string, ahead?: string]>; pages: Record<string, string>; headers: Record<string, string> } =
    JSON.parse(/^const VERSION = (.*);\n/.exec(code)![1]!);
  const ahead = (lang: string) => Object.keys(list.files).filter((file) => ['all', lang].includes(list.files[file]![1]!));
  return { code, ahead, ...list };
}

test('the service worker knows every file that a page may ask for, to the last byte', async () => {
  const { code, files, pages: kept, headers } = await readWorker();
  // Firefox takes no module in this place, and whoever has a worker already would then never get another one.
  expect(() => new Script(code)).not.toThrow();

  const built = globSync('{assets,tool-assets}/**', { cwd: dist, withFileTypes: true }).filter((file) => file.isFile());
  const checksums = built.map((file) => {
    const path = join(file.parentPath, file.name);
    return [relative(dist, path).replaceAll(sep, '/'), createHash('sha256').update(readFileSync(path)).digest('base64').slice(0, 16)];
  });
  expect(built.length).toBeGreaterThan(300);
  expect(Object.fromEntries(Object.entries(files).map(([file, [checksum]]) => [file, checksum]))).toEqual(Object.fromEntries(checksums));

  // What it gives out without a connection is what the site itself would answer.
  expect(Object.keys(kept).map((name) => `/${name}`).sort()).toEqual([...pages].sort());
  for (const address of pages) {
    const answer = await ask(address);
    expect(kept[address.slice(1)], address).toBe(await answer.text());
    for (const [name, value] of Object.entries(headers)) expect(value, name).toContain(answer.headers.get(name));
  }
  expect(headers).toHaveProperty('Content-Security-Policy');
});

test('the first visit brings the tools in one language, and no more than a photo or two would weigh', async () => {
  const { files, ahead } = await readWorker();
  const texts = (lang: string) => ahead(lang).filter((file) => !ahead('none').includes(file));
  for (const lang of Object.keys(LANGS)) {
    // The shell, every tool, and what they share.
    expect(texts(lang).length, lang).toBe(texts('en').length);
    for (const file of texts(lang)) expect(file).toMatch(new RegExp(`^assets/${lang}-`));
  }
  expect(texts('en').length).toBeGreaterThan(tools.length);

  // As Cloudflare packs them. What weighs more by far, such as the Chinese font, comes when somebody needs it.
  const packed = ahead('en').map((file) => brotliCompressSync(readFileSync(join(dist, file)), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length);
  const total = packed.reduce((sum, size) => sum + size, 0);
  expect(total).toBeGreaterThan(1_000_000);
  expect(total).toBeLessThan(2_500_000);
  expect(Object.keys(files).filter((file) => /NotoSans(SC|KR|JP)|libheif/.test(file) && ahead('en').includes(file))).toEqual([]);
  // Nor do the letters come of a script that the site itself is in no language of, however little such a font weighs.
  const fonts = ahead('en').flatMap((file) => /(\w+)_400Regular-[\w-]+\.ttf$/.exec(file)?.[1] ?? []);
  expect(fonts.sort()).toEqual(['Arimo', 'Caveat', 'MarckScript', 'NotoSansArabic', 'NotoSansDevanagari']);
});

/** The selectors of a rule: parted at the commas that are in no brackets. */
function selectorsOf(list: string): string[] {
  const all = [''];
  let depth = 0;
  for (const letter of list) {
    depth += letter === '(' ? 1 : letter === ')' ? -1 : 0;
    if (letter === ',' && depth === 0) all.push('');
    else all[all.length - 1] += letter;
  }
  return all;
}

test('what the oldest browsers cannot read of a style takes nothing with it that they need', () => {
  const { chrome, firefox, safari } = OLDEST;
  expect(config.build!.target).toEqual([`chrome${chrome}`, `edge${chrome}`, `firefox${firefox}`, `safari${safari}`, `ios${safari}`]);

  const styles = globSync('**/*.css', { cwd: dist });
  // One of each tool, and the one that they share.
  expect(styles.length).toBe(tools.length + 1);
  for (const file of styles) {
    const css = readFileSync(join(dist, file), 'utf8');
    // The build makes one rule of several that say the same. If a browser does not know one of the selectors, it leaves out all of them.
    for (const [, list] of css.matchAll(/([^{}]+)\{/g)) {
      if (list!.startsWith('@')) continue;
      const areLeftOut = selectorsOf(list!).map((selector) => ageStyle(`${selector}{}`) === '');
      expect(new Set(areLeftOut).size, `${file}: ${list}`).toBe(1);
    }
    // Whatever has a color that not all of them can make asks for a plain one first.
    expect(ageStyle(css).match(/[^{;]*(?<!var\(--plain(-tint)?,)var\(--nothing\)[^;}]*/g), file).toBeNull();
    // Firefox 115 puts what is chosen in such a list at its upper edge.
    expect(css.match(/[^{}]*\bselect\b[^{}]*\{[^{}]*min-height[^{}]*\}/g), file).toBeNull();
  }
});
