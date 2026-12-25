import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, normalize, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const ROOT = resolve(import.meta.dirname, '../..');
const PREFIX = '/tool-assets/';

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

/** Serves tools' static files (wasm, character maps…) from our own origin, in dev and in the build. */
export function toolAssets(): Plugin {
  const assets = collectAssets();
  let outDir = '';
  return {
    name: 'jackofsome-tool-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      // Outside Vite's root, so without this a new tool would need a restart to show up.
      server.watcher.add(join(ROOT, 'tools'));
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent((request.url ?? '').split('?')[0]!);
        if (!path.startsWith(PREFIX)) return next();
        const [id, name, ...rest] = path.slice(PREFIX.length).split('/');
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
      for (const [target, folder] of assets) cpSync(folder, join(outDir, PREFIX, target), { recursive: true });
    },
  };
}

/**
 * Turns "your files never leave the browser" from a promise into a rule: the
 * built page cannot connect to, or load anything from, another origin.
 *
 * The tag in the page works on any host, but only for the page and for workers
 * that inherit its policy (see `underPagePolicy` in `packages/kit`). The same
 * policy is also written to `_headers`, which Netlify and Cloudflare send
 * as response headers. A header covers every file, and only a header can refuse
 * framing.
 */
export function contentSecurityPolicy(): Plugin {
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
  return {
    name: 'jackofsome-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
    generateBundle() {
      const source = `/*\n  Content-Security-Policy: ${policy}; frame-ancestors 'none'\n`;
      this.emitFile({ type: 'asset', fileName: '_headers', source });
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
