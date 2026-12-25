import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, normalize, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const ROOT = resolve(import.meta.dirname, '../..');

/** `<folder>/<name>` → folder on disk, from `jackofsome.assets` in every tool's and package's package.json. */
function collectAssets(): Map<string, string> {
  const assets = new Map<string, string>();
  for (const home of ['tools', 'packages'].flatMap((parent) => readdirSync(join(ROOT, parent)).map((id) => join(ROOT, parent, id)))) {
    const packageFile = join(home, 'package.json');
    if (!existsSync(packageFile)) continue;
    const id = basename(home);
    const declared: Record<string, string> = JSON.parse(readFileSync(packageFile, 'utf8')).jackofsome?.assets ?? {};
    for (const [name, source] of Object.entries(declared)) {
      const folder = [join(home, 'node_modules', source), join(ROOT, 'node_modules', source)].find(existsSync);
      if (!folder) throw new Error(`"${id}" declares a missing asset folder: ${source}`);
      assets.set(`${id}/${name}`, folder);
    }
  }
  return assets;
}

/** Another one for every change in the files of these folders, or in their names. */
function fingerprint(folders: Map<string, string>): string {
  const hash = createHash('sha256');
  for (const [target, folder] of folders) {
    for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort()) {
      const path = join(folder, file);
      if (statSync(path).isFile()) hash.update(`${target}/${file}\n`).update(readFileSync(path));
    }
  }
  return hash.digest('hex').slice(0, 8);
}

const assets = collectAssets();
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
 * What a browser offers to pages and this site has no use for. It does use the clipboard, and it moves the focus by
 * itself. A photo taken on a phone comes through the file picker, which none of this touches. Of the three engines only
 * Chromium obeys the header, and these are the names that version 158 takes there. The ones that start with "ch-" are
 * left out: they are about what the browser tells the host. What is missing here a browser test finds out, because a page
 * can ask what it may do. Only about "unbounded-element" and "web-share" Chromium gives no answer.
 */
const UNUSED = `
  accelerometer aria-notify autoplay bluetooth browsing-topics camera captured-surface-control compute-pressure
  cross-origin-isolated deferred-fetch deferred-fetch-minimal digital-credentials-create digital-credentials-get
  display-capture encrypted-media fullscreen gamepad geolocation gyroscope hid identity-credentials-get idle-detection
  interest-cohort keyboard-map language-detector language-model local-fonts local-network local-network-access
  loopback-network magnetometer media-playback-while-not-visible microphone midi on-device-speech-recognition
  otp-credentials payment picture-in-picture private-state-token-issuance private-state-token-redemption
  publickey-credentials-create publickey-credentials-get screen-wake-lock serial speaker-selection storage-access
  summarizer sync-xhr translator unbounded-element usb web-app-installation web-share window-management
  xr-spatial-tracking
`.trim().split(/\s+/);

/** Texts of a tool or a package, in one language. */
const TOOL_TEXTS = /\/(packages|tools)\/[^/]+\/src\/locales\//;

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
        // Cloudflare reads a hundred rules and no more, so the texts of the tools go without. A browser asks for them
        // on every visit, and hears that nothing has changed. The texts of the shell have one: every page waits for them.
        const kept = Object.values(bundle)
          .filter((file) => file.fileName.startsWith('assets/') && !(file.type === 'chunk' && TOOL_TEXTS.test(file.facadeModuleId ?? '')))
          .map((file) => file.fileName);
        const rules = [
          ['/*', ...forAll],
          ...[`${TOOL_ASSETS}/*`, ...kept].map((path) => [`/${path}`, 'Cache-Control: public, max-age=31536000, immutable']),
        ];
        this.emitFile({ type: 'asset', fileName: '_headers', source: rules.map((rule) => `${rule.join('\n  ')}\n`).join('') });
      },
    },
  };
}

/**
 * Puts `src/preload.ts` in the place of the code that Vite wraps around every `import()` in the build. The file says why.
 * Vite has no setting for it. If a new version of Vite asks for that code by another name, the build stops here.
 */
export function wholeParts(): Plugin {
  let replaced = false;
  return {
    name: 'jackofsome-whole-parts',
    apply: 'build',
    enforce: 'pre',
    resolveId(id) {
      if (id !== '\0vite/preload-helper.js') return null;
      replaced = true;
      return join(import.meta.dirname, 'src/preload.ts');
    },
    buildEnd(error) {
      if (!error && !replaced) this.error('Vite no longer asks for its preload helper by the name in wholeParts().');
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
