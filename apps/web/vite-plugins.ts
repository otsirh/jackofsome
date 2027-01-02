import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, normalize, resolve, sep } from 'node:path';
import { normalizePath, transformWithOxc, type Plugin, type Rolldown } from 'vite';

const ROOT = resolve(import.meta.dirname, '../..');

/** Files in these folders that are kept for a time without a connection before anyone asks for them, from `jackofsome.ahead`. */
const ahead = new Set<string>();

/** `<folder>/<name>` → folder on disk, from `jackofsome.assets` in every tool's and package's package.json. */
function collectAssets(): Map<string, string> {
  const assets = new Map<string, string>();
  for (const home of ['tools', 'packages'].flatMap((parent) => readdirSync(join(ROOT, parent)).map((id) => join(ROOT, parent, id)))) {
    const packageFile = join(home, 'package.json');
    if (!existsSync(packageFile)) continue;
    const id = basename(home);
    const declared: { assets?: Record<string, string>; ahead?: string[] } = JSON.parse(readFileSync(packageFile, 'utf8')).jackofsome ?? {};
    for (const [name, source] of Object.entries(declared.assets ?? {})) {
      const folder = [join(home, 'node_modules', source), join(ROOT, 'node_modules', source)].find(existsSync);
      if (!folder) throw new Error(`"${id}" declares a missing asset folder: ${source}`);
      assets.set(`${id}/${name}`, folder);
    }
    for (const file of declared.ahead ?? []) ahead.add(`${id}/${file}`);
  }
  return assets;
}

/** All that is in a folder and in those inside it. Windows parts their names in a way of its own, and the site is the same wherever it is built. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((path) => statSync(join(folder, path)).isFile()).map((path) => path.replaceAll(sep, '/')).sort();

/** Another one for every change in the files of these folders, or in their names. */
function fingerprint(folders: Map<string, string>): string {
  const hash = createHash('sha256');
  for (const [target, folder] of folders) {
    for (const file of filesIn(folder)) hash.update(`${target}/${file}\n`).update(readFileSync(join(folder, file)));
  }
  return hash.digest('hex').slice(0, 8);
}

export const assets = collectAssets();
/**
 * Where they are on the site. The name comes from their content, as Vite does it with its own files: so a browser can
 * keep them, and a page from before a deploy never gets the new ones for its old code.
 */
const TOOL_ASSETS = `tool-assets/${fingerprint(assets)}`;

/** Serves tools' static files (wasm, character maps…) from our own origin, in dev and in the build. */
export function toolAssets(): Plugin {
  const prefix = `/${TOOL_ASSETS}/`;
  let outDir = '';
  return {
    name: 'jackofsome-tool-assets',
    // For `toolAssetUrl()` in packages/kit.
    config: () => ({ define: { 'import.meta.env.TOOL_ASSETS': JSON.stringify(TOOL_ASSETS) } }),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      // Outside Vite's root, so without this a new tool would need a restart to show up.
      server.watcher.add(join(ROOT, 'tools'));
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent((request.url ?? '').split('?')[0]!);
        if (!path.startsWith(prefix)) return next();
        const [id, name, ...rest] = path.slice(prefix.length).split('/');
        const folder = assets.get(`${id}/${name}`);
        const file = folder && normalize(join(folder, ...rest));
        if (!file || !file.startsWith(folder + sep) || !existsSync(file) || !statSync(file).isFile()) {
          response.statusCode = 404;
          return response.end();
        }
        if (file.endsWith('.wasm')) response.setHeader('Content-Type', 'application/wasm');
        createReadStream(file).pipe(response);
      });
    },
    writeBundle() {
      for (const [target, folder] of assets) cpSync(folder, join(outDir, prefix, target), { recursive: true });
    },
  };
}

/**
 * What a person would mind, and this site has no use for: that a page sees, hears or finds them, or gets to their screen,
 * their devices, their money or their passkeys. The clipboard is not here, because the tools copy and paste, and neither is
 * `web-share`: inside another app a file cannot be had in any other way. A photo taken on a phone comes through the file
 * picker, which none of this touches. Of the three engines only Chromium obeys the header.
 *
 * Only names that Chromium has had for years belong here. Brave and other browsers made from it leave some of the newer
 * features out, and for every name that they do not know they write a warning into the console of each page. The name
 * would protect nobody there: a browser that does not know it does not have the feature either. `bluetooth` is one that
 * Chromium knows everywhere but on Linux.
 */
const UNUSED = `
  accelerometer bluetooth camera display-capture fullscreen geolocation gyroscope hid idle-detection local-fonts
  magnetometer microphone midi payment publickey-credentials-create publickey-credentials-get screen-wake-lock serial
  usb window-management xr-spatial-tracking
`.trim().split(/\s+/);

/** Texts in one language, of the shell too. */
const TEXTS_IN = /\/src\/locales\/(\w+)\.ts$/;

/**
 * Writes `_headers`: what Cloudflare and Netlify send along with every file of the site.
 *
 * The Content-Security-Policy turns "your files never leave the browser" from a promise into a rule: the
 * built page cannot connect to, or load anything from, another origin. It is in the page as well. The
 * tag there works on any host, but only for the page and for workers that inherit its policy (see
 * `underPagePolicy` in `packages/kit`). A header covers every file, and only a header can refuse framing.
 */
export function headers(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  const forAll = [
    `Content-Security-Policy: ${policy}; frame-ancestors 'none'`,
    'Strict-Transport-Security: max-age=31536000',
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: no-referrer',
    `Permissions-Policy: ${UNUSED.map((name) => `${name}=()`).join(', ')}`,
    'Cross-Origin-Opener-Policy: same-origin',
    'Cross-Origin-Resource-Policy: same-origin',
  ];
  return {
    name: 'jackofsome-headers',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        // What is named after its content can be kept for a year. Each file has a rule of its own, because one for the
        // whole folder would also cover a file that is not there. Chromium keeps that answer too, through every reload,
        // and whoever comes in the middle of a deploy could not open the site until the next one. The folder of the
        // static files may have one rule: with one more file in it, it would have another name.
        // Cloudflare reads a hundred rules and no more, and there are twice as many texts. So those in one language share a
        // rule, and it does cover one that is not there. Nobody is locked out by that: only `src/preload.ts` and the
        // service worker ask for texts, and what has failed they ask for past all that the browser has kept.
        const kept = new Set(Object.values(bundle).filter(({ fileName }) => fileName.startsWith('assets/')).map((file) => {
          const language = file.type === 'chunk' && TEXTS_IN.exec(file.facadeModuleId ?? '')?.[1];
          return language ? `assets/${language}-*` : file.fileName;
        }));
        const rules = [
          ['/*', ...forAll],
          ...[`${TOOL_ASSETS}/*`, ...kept].map((path) => [`/${path}`, 'Cache-Control: public, max-age=31536000, immutable']),
        ];
        this.emitFile({ type: 'asset', fileName: '_headers', source: rules.map((rule) => `${rule.join('\n  ')}\n`).join('') });
      },
    },
  };
}

/** From this size on a file is fetched only when somebody needs it, unless it is a script: the fonts with thousands of characters, the HEIC decoder. */
const HEAVY = 1_000_000;
/** And so are the fonts for scripts that the site itself is in no language of, and those for signs. Each is small, but there are many. */
const RARE_FONT = /\/NotoSans(?!Arabic|Devanagari)\w+-[\w-]+\.ttf$/;

/**
 * Writes `service-worker.js`, which keeps the site in the browser: `src/service-worker.ts`, and in front of it the list
 * of all that this build has. README says how it works, under "Without a connection".
 *
 * `retired` is the way out if there should be no such worker any more. A browser keeps the one that it has until another
 * takes its place, so it is not enough to leave the file out: the build then writes one that takes itself away. So does
 * the dev server, always, because there may be one in the browser from a build that was served on the same port.
 */
export function serviceWorker({ retired = false } = {}): Plugin {
  let outDir = '';
  return {
    name: 'jackofsome-service-worker',
    // For `keepSite()`.
    config: (_, { command }) => ({ define: { 'import.meta.env.KEEPS_SITE': JSON.stringify(command === 'build' && !retired) } }),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/service-worker.js', async (_, response) => {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(await workerFrom('retired-service-worker.ts'));
      });
    },
    writeBundle: {
      // The last of all, because it goes by what is in the folder: that is what will be uploaded.
      order: 'post',
      sequential: true,
      async handler(_, bundle) {
        const code = retired ? await workerFrom('retired-service-worker.ts') : await withList(await workerFrom('service-worker.ts'), outDir, bundle);
        writeFileSync(join(outDir, 'service-worker.js'), code);
      },
    },
  };
}

/** The list in front of the worker. What is in it says the worker itself, at `VERSION`. */
async function withList(code: string, outDir: string, bundle: Rolldown.OutputBundle): Promise<string> {
  const read = (path: string) => readFileSync(join(outDir, path));
  const built = filesIn(outDir);

  const missing = [...ahead].filter((file) => !built.includes(`${TOOL_ASSETS}/${file}`));
  if (missing.length > 0) throw new Error(`Declared as needed ahead, and not there: ${missing.join(', ')}`);
  /** Everyone, those who read a language, or nobody. */
  const whoNeeds = (file: string, size: number) => {
    if (file.startsWith(TOOL_ASSETS)) return ahead.has(file.slice(TOOL_ASSETS.length + 1)) ? 'all' : undefined;
    const chunk = bundle[file];
    const language = chunk?.type === 'chunk' && TEXTS_IN.exec(chunk.facadeModuleId ?? '')?.[1];
    return language || ((size < HEAVY && !RARE_FONT.test(file)) || /\.m?js$/.test(file) ? 'all' : undefined);
  };
  const files = Object.fromEntries(
    built.filter((file) => /^(tool-)?assets\//.test(file)).map((file) => {
      const bytes = read(file);
      const checksum = createHash('sha256').update(bytes).digest('base64').slice(0, 16);
      return [file, [checksum, whoNeeds(file, bytes.length)].filter(Boolean)];
    }),
  );
  const pages = Object.fromEntries(
    built.filter((file) => /^[\w-]+\.html$/.test(file) && file !== '404.html').map((file) => [file.replace(/(index)?\.html$/, ''), read(file).toString()]),
  );
  // What goes along with every page, from the rule for all addresses.
  const rule = /^\/\*\n((?: {2}.*\n)+)/m.exec(read('_headers').toString())![1]!;
  const headers = Object.fromEntries(rule.trim().split(/\n\s*/).map((line) => line.split(/: (.*)/)));
  headers['Content-Type'] = 'text/html; charset=utf-8';

  const name = createHash('sha256').update(JSON.stringify([files, pages, headers, code])).digest('hex').slice(0, 8);
  return `const VERSION = ${JSON.stringify({ name, files, pages, headers })};\n${code}`;
}

/** A script that needs no other, which is all that every browser takes for a service worker. The types are gone, and the comments stay. */
export async function workerFrom(file: 'service-worker.ts' | 'retired-service-worker.ts'): Promise<string> {
  const path = join(import.meta.dirname, 'src', file);
  return (await transformWithOxc(readFileSync(path, 'utf8'), path, { target: 'es2023' })).code;
}

/**
 * Puts `src/preload.ts` in the place of the code that Vite wraps around every `import()` in the build. The file says why.
 * Vite has no setting for it. If a new version of Vite asks for that code by another name, the build stops here.
 */
export function wholeParts(): Plugin {
  let replaced = false;
  /** All that there are, each after those that it imports. */
  let scripts: string[] = [];
  return {
    name: 'jackofsome-whole-parts',
    apply: 'build',
    enforce: 'pre',
    config: () => ({
      build: {
        modulePreload: {
          // Vite lists the files of a part in another order, and none if there is only one, such as the texts in a language.
          resolveDependencies: (file, files, { hostType }) => (hostType === 'js' ? scripts.filter((one) => one === file || files.includes(one)) : files),
          // It would have an older Safari fetch what the pages name once more.
          polyfill: false,
        },
      },
    }),
    resolveId(id) {
      if (id !== '\0vite/preload-helper.js') return null;
      replaced = true;
      return normalizePath(join(import.meta.dirname, 'src/preload.ts'));
    },
    // Before Vite writes the lists into the code.
    generateBundle(_, bundle) {
      const found = new Set<string>();
      scripts = [];
      const place = (name: string) => {
        const chunk = bundle[name];
        if (chunk?.type !== 'chunk' || found.has(name)) return;
        found.add(name);
        chunk.imports.forEach(place);
        scripts.push(name);
      };
      Object.keys(bundle).forEach(place);
    },
    buildEnd(error) {
      if (!error && !replaced) this.error('Vite no longer asks for its preload helper by the name in wholeParts().');
    },
  };
}

/**
 * So that the page can take a click, pdf-lib pauses now and then while it reads or writes a long file. It does so with a
 * timer, and in a tab that nobody looks at each of those takes a second, later a minute. In the build it gets `breathe()`
 * from the kit instead. If a new version of pdf-lib has its pause in another file, the build stops here.
 */
export function pausesOfPdfLib(): Plugin {
  let replaced = false;
  return {
    name: 'jackofsome-pauses-of-pdf-lib',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('/@cantoo/pdf-lib/es/utils/async.js')) return null;
      replaced = true;
      // A copy: if it were imported, the file with pdf-lib, which is large, would get a new name with every change in the kit.
      const breathe = readFileSync(join(ROOT, 'packages/kit/src/breathe.ts'), 'utf8');
      return { code: `${breathe}\nexport { breathe as waitForTick };`, moduleType: 'ts' };
    },
    buildEnd(error) {
      if (!error && !replaced) this.error('pdf-lib no longer pauses in the file named in pausesOfPdfLib().');
    },
  };
}

/**
 * The HEIC decoder's loader also runs under Node and asks for Node's own modules there.
 * A browser never reaches that code, so it gets nothing in their place, and the build
 * has no reason to warn that they are missing.
 */
export function withoutNodeModules(packageName: string): Plugin {
  const NOTHING = '\0jackofsome-nothing';
  return {
    name: 'jackofsome-without-node-modules',
    enforce: 'pre',
    resolveId: (id, importer) => (importer?.includes(`/node_modules/${packageName}/`) && ['fs', 'path', 'crypto'].includes(id) ? NOTHING : null),
    load: (id) => (id === NOTHING ? 'export default {};' : null),
  };
}
