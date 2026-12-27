import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { create, type Font } from '@cantoo/fontkit';
import { normalizePath, parseSync, type Plugin } from 'vite';
import { assets } from './vite-plugins.ts';

const NODE_MODULES = resolve(import.meta.dirname, '../../node_modules');

/** The files in which a package says whose it is and what others may do with it, by their path. Code may be called that too. */
const LICENSE_FILE = /(licen[sc]e|copying|notice|copyright|legal)(?!.*\.([cm]?[jt]sx?|json|map)$)/i;

/** Such as "Copyright 2012 …", "Copyright (c) …" and "© 1998 …". */
const COPYRIGHT = /copyright\s+(\(c\)|©|\d{4})|(\(c\)|©)\s*\d{4}/i;

/** The licenses that ask only to go along with the work, by words that stand in each: MIT, BSD, ISC, Apache, OFL and CC0. */
const GOES_ALONG = [
  /Permission is hereby granted, free of charge/,
  /Redistribution and use in source and binary forms/,
  /Permission to use, copy, modify, and\/or distribute this software/,
  /Apache License,?\s+Version 2\.0/,
  /SIL OPEN FONT LICENSE Version 1\.1/,
  /CC0 1\.0 Universal/,
];

/** What a package calls them in its package.json. */
const GOES_ALONG_NAMES = ['MIT', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'OFL-1.1', 'CC0-1.0'];

/** What licenses that ask for more are called: the ones of GNU, Mozilla and Eclipse, and those that forbid to sell. */
const MORE = /(General|Mozilla|Eclipse)\s+Public\s+License|\b[AL]?GPL|\bCDDL\b|Commons\s+Clause|Business\s+Source|Non-?Commercial|Share-?Alike/i;

/** The packages that ask for more. Somebody has read it, and the top of the list says what they want to be said. */
const ASKS_FOR_MORE: Record<string, { license: string; file: RegExp; say: (folder: string) => string }> = {
  'libheif-js': { license: 'LGPL-3.0', file: /LICENSE$/, say: aboutLibheif },
  'pdfjs-dist': { license: 'Apache-2.0', file: /LICENSE_LIBERATION$/, say: aboutLiberationSans },
};

/** Packages under the MIT License that hold no copy of it, and where they say whose they are. Somebody has looked at them. */
const MIT_WITHOUT_COPY: Record<string, RegExp> = {
  brotli: /"author":"([^"<]*[^"< ])/,
  'core-js': /copyright: '([^']+)'/,
  dfa: /"author":"([^"<]*[^"< ])/,
};

/**
 * The build tools leave a few small functions in the scripts. Their packages list the licenses of everything that the
 * tools themselves are made of, and of that only this goes out. The functions of Rolldown come from esbuild.
 */
const GOES_OUT_IN_PART: Record<string, RegExp> = {
  'vite/LICENSE.md': /^[^]+?(?=\n# Licenses of bundled dependencies)/,
  'rolldown/THIRD-PARTY-LICENSE': /MIT License\s+Copyright \(c\) \d+ Evan Wallace[^]+?(?=\n---)/,
};

/** How a style takes in another one, or a file as a part of itself. The build tells nobody about either. */
const TAKES_IN = /@import|\bfrom\s+['"]|\?inline\b/;

interface About {
  name: string;
  version: string;
  license: unknown;
}

interface Notice {
  /** The package, and where in it this stands. */
  place: string;
  text: string;
  asksForMore?: boolean;
}

/** What the site is put together from. */
const sources = new Set<string>();
/** What the workers consist of. They are built before the pages, and there nobody says any more what they were made of. */
const workerFiles = new Set<string>();

/**
 * Writes `licenses.txt`: whose work goes out with the site besides our own, with the notices and the licenses that ask to
 * go along. It goes by what is really in the build, so it is right after every `npm update`. Vite can write such a list
 * too (`build.license`), but that one leaves out the workers, the fonts and what is only copied.
 */
export function licenses(): Plugin {
  let isWorker = false;
  let root = '';
  return {
    name: 'jackofsome-licenses',
    apply: 'build',
    // Otherwise a small file goes into the script or the style that asks for it, and the build does not say that it did.
    config: () => ({ build: { assetsInlineLimit: 0 } }),
    configResolved(config) {
      ({ isWorker, root } = config);
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const file of Object.values(bundle)) {
          const origins = file.type === 'chunk' ? file.moduleIds : file.originalFileNames;
          for (const origin of origins) sources.add(origin.startsWith('\0') ? origin : resolve(root, origin.replace(/\?.*/, '')));
          if (isWorker) workerFiles.add(file.fileName);
          else if (file.type === 'asset' && file.fileName.startsWith('assets/') && origins.length === 0 && !workerFiles.has(file.fileName)) {
            this.error(`Nobody says what ${file.fileName} was made of. The build of the workers needs licenses() among its plugins too.`);
          }
        }
        if (isWorker) return;
        const copied = [...assets.values()].flatMap((folder) => readdirSync(folder, { encoding: 'utf8', recursive: true }).map((file) => join(folder, file)));
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: listLicenses([...sources, ...copied]) });
      },
    },
  };
}

/** Whose these files are, with every notice and license that goes along. Stops at a package without a license that we know. */
export function listLicenses(files: string[]): string {
  const packages = new Map<string, string[]>();
  // Windows writes a path its own way, and would find no package in it.
  for (const file of files.map((file) => normalizePath(file)).sort()) {
    if (/\.(css|html)$/.test(file) && TAKES_IN.test(readFileSync(file, 'utf8'))) {
      throw new Error(`${file} takes something in, and the build does not say what. Import it in a script instead.`);
    }
    const folder = packageOf(file);
    if (folder) packages.set(folder, [...(packages.get(folder) ?? []), file]);
  }
  const names: string[] = [];
  const statements: string[] = [];
  /** Every text once, with all the places where it stands. */
  const texts = new Map<string, string[]>();
  for (const folder of [...packages.keys()].sort()) {
    const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const licenses = licensesOf(folder, about);
    names.push(`${about.name} ${about.version} (${about.license})`);
    if (licenses.some(({ asksForMore }) => asksForMore)) statements.push(ASKS_FOR_MORE[about.name]!.say(folder));
    const own = packages.get(folder)!;
    for (const { place, text } of [...licenses, ...noticesInCode(own, about, licenses), ...noticesInFonts(own, about, licenses)]) {
      texts.set(text, [...(texts.get(text) ?? []), place]);
    }
  }
  const rule = '='.repeat(80);
  const copies = [...texts].map(([text, places]) => `${rule}\n${places.join('\n')}\n${rule}\n\n${text}`);
  return `${[INTRODUCTION, names.join('\n'), ...statements, ...copies].join('\n\n')}\n`;
}

/** The folder of the package that a file is from. Our own have none: the build knows them by where they really are. */
function packageOf(file: string): string | undefined {
  if (file.startsWith('\0jackofsome-')) return;
  // What the build tools add is called "\0vite/modulepreload-polyfill.js" or "\0rolldown/runtime.js".
  return /^.*\/node_modules\/(@[^/]+\/)?[^/]+/.exec(file.startsWith('\0') ? normalizePath(join(NODE_MODULES, file.slice(1))) : file)?.[0];
}

function licensesOf(folder: string, about: About): Notice[] {
  const { name, version, license } = about;
  // The files alone do not tell. They may be only about what the package took from others.
  if (license !== ASKS_FOR_MORE[name]?.license && !`${license}`.split(' AND ').every((one) => GOES_ALONG_NAMES.includes(one))) {
    throw new Error(`${name} ${version} goes out with the site, and licenses.ts does not know the license ${license} from its package.json. Read what it asks for.`);
  }
  const found = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => normalizePath(relative(folder, join(entry.parentPath, entry.name))))
    // In a folder "node_modules" are other packages, with licenses of their own.
    .filter((file) => LICENSE_FILE.test(file) && !file.startsWith('node_modules'))
    .sort();
  if (found.length === 0) return [withoutCopy(name, `${name} ${version}`, JSON.stringify(about))];
  return found.map((file) => {
    const whole = readFileSync(join(folder, file), 'utf8').replaceAll('\r', '');
    const text = (GOES_OUT_IN_PART[`${name}/${file}`]?.exec(whole)?.[0] ?? whole).trim();
    const asksForMore = ASKS_FOR_MORE[name]?.file.test(file);
    // There may be several licenses in one text.
    if (!asksForMore && (MORE.test(text) || !GOES_ALONG.some((words) => words.test(text)))) {
      throw new Error(`${name} ${version} goes out with the site, and licenses.ts does not know the license in its ${file}. Read what it asks for.`);
    }
    return { place: `${name} ${version}, ${file}`, text, asksForMore };
  });
}

/** `place` is what the list calls the package, and `source` is where it says whose it is. */
function withoutCopy(name: string, place: string, source: string): Notice {
  const owner = MIT_WITHOUT_COPY[name]?.exec(source)?.[1];
  if (!owner) throw new Error(`${place} goes out with the site, and there is no license with it that licenses.ts knows. Find out what it asks for.`);
  return { place, text: `It is under the MIT License and comes without a copy of that. It says whose it is:\n\n${owner}\n\nThis is the text of the license:\n\n${MIT}` };
}

/**
 * What is said only in the code. A package that took something from others often names them just there, and our scripts go
 * out without comments.
 */
function noticesInCode(files: string[], { name, version }: About, licenses: Notice[]): Notice[] {
  const known = licenses.map(({ text }) => text).join('\n');
  /** The same words may stand in many files, each time below another year. They are listed once, below all of the years. */
  const notices = new Map<string, Set<string>>();
  /** The code of other packages inside this one. */
  const inside = new Map<string, string>();
  for (const { path, code, from } of files.filter((file) => /^[^\0].*\.[cm]?js$/.test(file)).flatMap(scriptsIn)) {
    if (from) inside.set(from, `${inside.get(from) ?? ''}\n${code}`);
    for (const comment of COPYRIGHT.test(code) || /licen[sc]e|GPL/i.test(code) ? commentsIn(path, code) : []) {
      if (MORE.test(comment)) throw new Error(`${name} ${version} goes out with the site, and a comment in ${path} names a license that asks for more than to go along. Read it.`);
      const owners = comment.split('\n').filter((line) => COPYRIGHT.test(line));
      if (owners.every((line) => known.includes(line.trim()))) continue;
      // What comes after the license is about the code.
      const paragraphs = comment.trim().split(/\n\s*\n/);
      const text = paragraphs.slice(0, paragraphs.findLastIndex((part) => /licen[sc]e/i.test(part) || COPYRIGHT.test(part)) + 1).join('\n\n');
      const [, owner = '', rest = text] = /^(copyright.*)\n\n([^]+)$/i.exec(text) ?? [];
      notices.set(rest, (notices.get(rest) ?? new Set()).add(owner));
    }
  }
  const texts = [...notices].map(([rest, owners]) => `${[...owners].sort().join('\n')}\n\n${rest}`.trim());
  return [
    ...(texts.length > 0 ? [{ place: `${name} ${version}, in its code`, text: texts.join(`\n\n${'-'.repeat(80)}\n\n`) }] : []),
    ...[...inside].map(([other, code]) => withoutCopy(other, `${other}, inside ${name} ${version}`, code)),
  ];
}

/** What a font says of itself. The license that comes with it may name somebody else, or another year. */
function noticesInFonts(files: string[], { name, version }: About, licenses: Notice[]): Notice[] {
  const known = licenses.map(({ text }) => text).join('\n');
  const notices = files.filter((file) => /\.(ttf|otf|woff2?)$/.test(file)).map((file) => (create(readFileSync(file)) as Font).copyright?.trim() ?? '');
  const text = [...new Set(notices)].filter((notice) => !known.includes(notice)).sort().join('\n');
  return text ? [{ place: `${name} ${version}, inside the font`, text }] : [];
}

/** A script, and those that its package has put it together from. The source map holds them whole, with their comments. */
function scriptsIn(file: string): { path: string; code: string; from?: string }[] {
  const script = { path: file, code: readFileSync(file, 'utf8') };
  const map = [`${file}.map`, `${file.replace('.min.', '.')}.map`].find(existsSync);
  if (!map) return [script];
  const { sources, sourcesContent }: { sources: string[]; sourcesContent?: (string | null)[] } = JSON.parse(readFileSync(map, 'utf8'));
  return [
    script,
    ...sources.map((path, index) => ({ path, code: sourcesContent?.[index] ?? '', from: /\bnode_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1] })),
  ];
}

/** The comments, without the marks. Lines below each other that start with "//" are one. */
function commentsIn(path: string, code: string): string[] {
  const { comments, errors } = parseSync(/[^/]+\.[cm]?[jt]sx?$/.exec(path)?.[0] ?? 'script.js', code);
  if (errors.length > 0) throw new Error(`licenses.ts cannot read ${path}: ${errors[0]!.message}`);
  const found: { isLine: boolean; text: string; end: number }[] = [];
  for (const { type, value, start, end } of comments) {
    const isLine = type === 'Line';
    const last = found.at(-1);
    if (isLine && last?.isLine && !code.slice(last.end, start).trim()) found[found.length - 1] = { isLine, text: `${last.text}\n${value}`, end };
    else found.push({ isLine, text: value, end });
  }
  return found.map(({ text }) => text.replaceAll('\r', '').replaceAll(/^[ \t]*\**!?[ \t]?/gm, ''));
}

function aboutLibheif(folder: string): string {
  // The package does not say exactly which versions it holds. The libraries do.
  const wasmBinary = readFileSync(join(folder, 'libheif-wasm/libheif.wasm'));
  const library = createRequire(import.meta.url)(join(folder, 'libheif-wasm/libheif.js'))({ wasmBinary });
  const memory = Buffer.from(library.HEAPU8.buffer);
  const version = library._de265_get_version();
  return `HEIC photos are opened with libheif ${library.heif_get_version()} and libde265 ${memory.toString('latin1', version, memory.indexOf(0, version))}.
Both libraries, and their use here, are covered by the GNU Lesser General Public
License, version 3. Its text and that of the GNU General Public License are
below, under libheif-js.
The libraries are in a file of their own, assets/libheif-*.wasm, exactly as they
come in that package, and can be replaced there with another version of them.
The script that loads them is from the same package, and is a part of
assets/heic.worker-*.js.
Their source code: https://github.com/strukturag/libheif
and https://github.com/strukturag/libde265
How they are compiled: https://github.com/catdad-experiments/libheif-js`;
}

function aboutLiberationSans(folder: string): string {
  const font = readFileSync(join(folder, 'standard_fonts/LiberationSans-Regular.ttf'), 'latin1');
  return `A PDF may name a font such as Arial without holding it. Its text is then shown
in Liberation Sans ${/Version (\d[\d.]*)/.exec(font)![1]}.
These fonts are covered by the GNU General Public License, version 2, with an
exception for the documents that they are used in. Its text is below, under
pdfjs-dist.
They are in tool-assets/*/pdf/standard_fonts/LiberationSans-*.ttf, exactly as
they come in that package.
Their source code: https://github.com/liberationfonts/liberation-1.7-fonts`;
}

const INTRODUCTION = `WHAT THIS SITE IS MADE OF

Besides its own code, this site holds the work of other people. Here is whose it
is, with the notices and the licenses that ask to go along with it. The list is
made together with the site, from what really is in it.

All of these packages can be found at https://www.npmjs.com. Where one of them
holds the work of others, the notices for that are here too. Which version that
is, only some of them say.`;

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
