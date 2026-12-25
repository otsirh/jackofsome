/** What may go out with the site: only what has a license that we know. Here npm brings packages that nobody has seen yet. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { listLicenses } from '../licenses.ts';

const folder = mkdtempSync(join(tmpdir(), 'jackofsome-licenses-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const MIT = 'Copyright (c) 2020 Ann Example\n\nPermission is hereby granted, free of charge, to any person obtaining a copy';

/** Puts the package "made-up" with these files into a project of its own, and says where its script is. */
function install(files: Record<string, string>): string {
  const home = join(mkdtempSync(join(folder, 'project-')), 'node_modules/made-up');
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

test('a script that was put together from others brings their notices along', () => {
  const map = (path: string, code: string) => JSON.stringify({ version: 3, sources: [path], sourcesContent: [code], mappings: '' });
  const files = { LICENSE: MIT, 'index.js': 'export default 1;' };
  expect(listLicenses([install({ ...files, 'index.js.map': map('../src/two.ts', '/* Copyright 1999 Bob Example */ export const two: number = 2;') })])).toContain('Copyright 1999 Bob Example');
  // One that has no license with it needs somebody to look at it.
  const inside = install({ ...files, 'index.js.map': map('webpack://made-up/./node_modules/@who/knows/index.js', 'export default 2;') });
  expect(() => listLicenses([inside])).toThrow('@who/knows, inside made-up 1.2.3 goes out with the site');
});

test.each(["@import 'made-up/style.css';", 'a { background: url(made-up/a.png) }'])('the build stops at a style of ours that has "%s"', (code) => {
  const style = join(folder, 'own.css');
  writeFileSync(style, code);
  // The build does not say that anything from a package came in this way.
  expect(() => listLicenses([style])).toThrow('own.css takes something in');
});
