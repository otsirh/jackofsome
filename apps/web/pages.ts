import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Localized } from '@jackofsome/kit';
import sharp from 'sharp';
import type { Plugin } from 'vite';
import english from './src/locales/en.ts';
import { waiting } from './waiting.ts';

const TOOLS = resolve(import.meta.dirname, '../../tools');

/** Where people find the site. Search engines and messengers take only whole addresses. */
const SITE = 'https://jackofsome.com';

/**
 * Shows a text in a page that stays empty, until something stands in it. It waits ten seconds, so that nobody sees it
 * whose connection is only slow. It is in the style because in the page itself a search engine would take it for what
 * the page is about.
 */
const WAITING = `
  noscript p, #root:empty::after { display: block; max-width: 100ch; margin: 24px auto; padding: 0 24px; font: 1rem/1.5 system-ui, sans-serif; }
  #root:empty::after {
    content: "${Object.values(waiting).join('\\a\\a ')}";
    white-space: pre-line; unicode-bidi: plaintext; animation: waiting .5s 10s backwards;
  }
  @keyframes waiting { from { visibility: hidden; opacity: 0; } }
  @media (scripting: none) { #root:empty::after { animation: none; } }
`;

interface Page {
  /** Its address, without the slash in front. */
  path: string;
  title: string;
  /** The title without the name of the site, which messengers show beside it. */
  name: string;
  description: string;
}

/** Every page that people can be sent to. The titles are the ones that `useTitle` in src/Shell.tsx sets. */
async function findPages(): Promise<Page[]> {
  const tools = readdirSync(TOOLS).filter((id) => existsSync(join(TOOLS, id, 'manifest.ts')));
  const ofTools = tools.map(async (id): Promise<Page> => {
    const about: Record<'name' | 'description', Localized<string>> = await import(pathToFileURL(join(TOOLS, id, 'about.ts')).href);
    return { path: id, title: `${about.name.en} · jackofsome`, name: about.name.en, description: `${about.description.en} ${english.lead}` };
  });
  const home = { path: '', title: 'jackofsome', name: 'jackofsome', description: `${english.headline}. ${english.lead}` };
  return [home, ...(await Promise.all(ofTools))];
}

function introduce({ path, title, name, description }: Page): string[] {
  const preview = { type: 'website', site_name: 'jackofsome', title: name, description, url: `${SITE}/${path}`, image: `${SITE}/icon-512.png` };
  return [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${SITE}/${path}" />`,
    ...Object.entries(preview).map(([property, content]) => `<meta property="og:${property}" content="${escape(content)}" />`),
  ];
}

/**
 * Makes a page for every tool, and one for the addresses that do not exist. They all start the same site, which reads
 * the address, so they differ only in what they say before that: the title and the description that search engines
 * list and messengers show under a link. Messengers run no scripts, and search engines not always.
 *
 * They say it in English. The address does not tell in which language it will be read, so there can be only one, and
 * English is what the site itself speaks to whoever asks for no language it knows. A search engine that does run the
 * scripts is such a visitor, and finds the same words before and after.
 */
export function pages(): Plugin {
  let base = '';
  return {
    name: 'jackofsome-pages',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'icon', sizes: '32x32', href: `${base}favicon.ico` }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}icon-512.png` }, injectTo: 'head' },
      { tag: 'style', children: WAITING, injectTo: 'head' },
    ],
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const write = (fileName: string, source: string | Uint8Array) => this.emitFile({ type: 'asset', fileName, source });
        const index = bundle['index.html'];
        if (index?.type !== 'asset') this.error('Vite no longer makes index.html before pages() runs.');
        const template = String(index.source);
        const fill = (head: string[], withoutScripts: string) =>
          template
            .replace('<title>jackofsome</title>', () => head.join('\n    '))
            .replace('<div id="root">', (root) => `<noscript><p>${escape(withoutScripts)}</p></noscript>\n    ${root}`);

        const found = await findPages();
        for (const page of found) {
          const html = fill(introduce(page), `${page.description} The page needs JavaScript for that.`);
          if (page.path) write(`${page.path}.html`, html);
          else index.source = html;
        }
        write('404.html', fill(['<title>jackofsome</title>', '<meta name="robots" content="noindex" />'], english.notFound));

        const addresses = found.map(({ path }) => `  <url><loc>${SITE}/${path}</loc></url>\n`);
        write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses.join('')}</urlset>\n`);
        write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

        const icon = readFileSync(join(import.meta.dirname, 'public/icon.svg'), 'utf8');
        write('favicon.ico', ico(await draw(icon, 32)));
        // Phones cut it into a shape of their own, so here it has no round corners.
        write('icon-512.png', await draw(icon.replace(/ rx="\d+"/, ''), 512));
      },
    },
  };
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** Makes a picture of an icon that is 32 units wide. Phones, previews of links and older browsers do not take the drawing itself. */
const draw = (svg: string, size: number) => sharp(Buffer.from(svg), { density: (72 * size) / 32 }).png().toBuffer();

/** An .ico file with one picture in it, 32 pixels wide: a table of contents, and then the PNG as it is. */
function ico(png: Buffer): Buffer {
  const contents = Buffer.from([0, 0, 1, 0, 1, 0, 32, 32, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
  contents.writeUInt32LE(png.length, 14);
  return Buffer.concat([contents, png]);
}
