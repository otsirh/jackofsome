/** What may go out with the site: only what has a license that we know. Here npm brings packages that nobody has seen yet. */
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, type Rolldown } from 'vite';
import { afterAll, expect, test } from 'vitest';
import { licenses, listLicenses } from '../licenses.ts';

const folder = mkdtempSync(join(tmpdir(), 'jackofsome-licenses-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const MIT = 'Copyright (c) 2020 Ann Example\n\nPermission is hereby granted, free of charge, to any person obtaining a copy';

/** Puts the package "made-up" with these files into a project, one of its own if none is given, and says where its script is. */
function install(files: Record<string, string>, home = join(mkdtempSync(join(folder, 'project-')), 'node_modules/made-up')): string {
  const about = { name: 'made-up', version: '1.2.3', license: 'MIT', author: 'Ann Example <ann@example.com>' };
  for (const [name, content] of Object.entries({ 'package.json': JSON.stringify(about), 'index.js': 'export default 1;', ...files })) {
    mkdirSync(dirname(join(home, name)), { recursive: true });
    writeFileSync(join(home, name), content);
  }
  return join(home, 'index.js');
}

test('a package is in the list with all of its licenses', () => {
  const taken = { 'src/taken/COPYING': MIT.replace('Ann', 'Bob'), 'dist/all.js.LICENSE.txt': MIT.replace('Ann', 'Eve'), 'licenses/dan.txt': MIT.replace('Ann', 'Dan') };
  const list = listLicenses([install({ 'LICENSE.md': MIT, 'src/license.js': 'export const license = "MIT";', ...taken }), '/our/own/script.js']);
  expect(list).toContain('\nmade-up 1.2.3 (MIT)\n');
  for (const text of [MIT, ...Object.values(taken)]) expect(list).toContain(text);
  expect(list).not.toContain('/our/own');
});

test.each([
  ['nothing at all', {}],
  ['only a word about it', { 'README.md': 'License: MIT' }],
  ['a license that nobody has read', { LICENSE: 'You may look at this, and nothing else.' }],
  ['a license that asks for more', { LICENSE: 'GNU GENERAL PUBLIC LICENSE Version 3' }],
  ['a license that asks for more, beside one that does not', { LICENSE: `${MIT}\n\nGNU GENERAL PUBLIC LICENSE Version 3` }],
  ['a license that asks for more, in a part of it', { LICENSE: MIT, 'src/taken/COPYING': 'GNU GENERAL PUBLIC LICENSE Version 3' }],
  ['a license that asks for more, among the ones of what it took', { LICENSE: MIT, 'dist/all.js.LEGAL.txt': `${MIT}\n\nUnder the Mozilla Public License, v. 2.0.` }],
  ['a license that asks for more, only in its code', { LICENSE: MIT, 'index.js': '/* Under the terms of the Mozilla\n * Public License, v. 2.0. */' }],
  ['only the licenses of what it took', { 'package.json': JSON.stringify({ name: 'made-up', version: '1.2.3', license: 'MPL-2.0' }), 'dist/all.js.LICENSE.txt': MIT }],
  ['the license of another package that it needs', { 'node_modules/other/LICENSE': MIT }],
])('the build stops at a package that has %s', (_, files) => {
  expect(() => listLicenses([install(files)])).toThrow('made-up 1.2.3 goes out with the site');
});

test('a notice that stands only in the code is in the list', () => {
  const code = `
    // Copyright 1999 Bob Example
    // Under the MIT license.

    /*
     * Copyright 2001 Eve Example
     *
     * Licensed under the Apache License, Version 2.0.
     *
     * What follows adds two numbers.
     */
    /* Copyright 2003 Eve Example

       Licensed under the Apache License, Version 2.0. */
    export default "Copyright 2005 Nobody"; // This is not about anybody.
    /* Copyright (c) 2020 Ann Example */
  `;
  const list = listLicenses([install({ LICENSE: MIT, 'index.js': code })]);
  expect(list.slice(list.indexOf('made-up 1.2.3, in its code')).replaceAll(/[=-]{80}/g, '~')).toBe(`made-up 1.2.3, in its code
~

Copyright 1999 Bob Example
Under the MIT license.

~

Copyright 2001 Eve Example
Copyright 2003 Eve Example

Licensed under the Apache License, Version 2.0.
`);
});

test('a notice that stands only inside a font is in the list', () => {
  const copy = (font: string, license: string) => {
    const place = join(dirname(install({ LICENSE: license })), 'font.ttf');
    copyFileSync(createRequire(import.meta.url).resolve(`@expo-google-fonts/${font}`), place);
    return listLicenses([place]);
  };
  const math = 'noto-sans-math/400Regular/NotoSansMath_400Regular.ttf';
  const own = 'Copyright 2022 Google LLC. All Rights Reserved.';
  expect(copy(math, MIT)).toContain(`\nmade-up 1.2.3, inside the font\n${'='.repeat(80)}\n\n${own}\n`);
  // What the license says too does not stand there twice.
  expect(copy(math, `${own}\n\n${MIT}`)).not.toContain('inside the font');
});

test('a script that was put together from others brings their notices along', () => {
  const map = (path: string, code: string) => JSON.stringify({ version: 3, sources: [path], sourcesContent: [code], mappings: '' });
  const files = { LICENSE: MIT, 'index.js': 'export default 1;' };
  expect(listLicenses([install({ ...files, 'index.js.map': map('../src/two.ts', '/* Copyright 1999 Bob Example */ export const two: number = 2;') })])).toContain('Copyright 1999 Bob Example');
  // One that has no license with it needs somebody to look at it.
  const inside = install({ ...files, 'index.js.map': map('webpack://made-up/./node_modules/@who/knows/index.js', 'export default 2;') });
  expect(() => listLicenses([inside])).toThrow('@who/knows, inside made-up 1.2.3 goes out with the site');
});

test.each([
  ['own.css', "@import 'made-up/a.css';"],
  ['own.css', "a { composes: b from 'made-up/a.css' }"],
  ['own.css', 'a { background: url(made-up/a.png?inline) }'],
  ['own.html', "<style>@import 'made-up/a.css';</style>"],
])('the build stops at %s with "%s"', (name, code) => {
  // It does not say that anything from a package came in this way.
  writeFileSync(join(folder, name), code);
  expect(() => listLicenses([join(folder, name)])).toThrow(`${name} takes something in`);
  // The same in a package: whatever it takes in may be of another one.
  expect(() => listLicenses([install({ LICENSE: MIT, [name]: code }).replace('index.js', name)])).toThrow(`${name} takes something in`);
});

test('a package is in the list by whatever way it comes in, however small it is', async () => {
  const root = realpathSync(mkdtempSync(join(folder, 'site-')));
  const site = {
    'index.html': '<script type="module" src="/main.js"></script><img src="/node_modules/in-page/a.png">',
    'main.js': `
      import script from 'by-script';
      import text from 'as-text/a.txt?raw';
      import 'by-style/a.css';
      import './own.css';
      console.log(script, text, new URL('by-address/a.png', import.meta.url).href);
      new Worker(new URL('./own.worker.js', import.meta.url), { type: 'module' });
    `,
    'own.css': 'a { background: url(in-style/a.png) }',
    'own.worker.js': "import script from 'in-worker'; postMessage([script, new URL('by-address-in-worker/a.png', import.meta.url).href]);",
  };
  const packages = ['in-page', 'by-script', 'as-text', 'by-style', 'by-address', 'in-style', 'in-worker', 'by-address-in-worker'];
  for (const [name, content] of Object.entries(site)) writeFileSync(join(root, name), content);
  for (const name of packages) {
    const files = { 'index.js': 'export default "A few words of theirs";', 'a.css': 'b { color: red }', 'a.png': 'A small picture', 'a.txt': 'A few words of theirs' };
    install({ 'package.json': JSON.stringify({ name, version: '1.2.3', license: 'MIT' }), LICENSE: MIT, ...files }, join(root, 'node_modules', name));
  }

  const plugins = () => [licenses()];
  const { output } = (await build({ root, configFile: false, logLevel: 'silent', build: { write: false }, plugins: plugins(), worker: { format: 'es', plugins } })) as Rolldown.RolldownOutput;
  const list = String((output.find(({ fileName }) => fileName === 'licenses.txt') as Rolldown.OutputAsset).source);
  expect(packages.filter((name) => !list.includes(`\n${name} 1.2.3 (MIT)\n`))).toEqual([]);
});
