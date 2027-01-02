import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { tagged, type Part } from '../../../packages/pdf/test/tagged.ts';
import { put } from './put.ts';

const GUIDE: Part[] = [['Document', '',
  ['H1', '', [0, 'Care of the machine']],
  ['P', '', [0, 'Clean it once a week.']],
  ['Figure', '/Alt (A brush with a long handle)', [0, 'xxx']],
  ['L', '', ['LI', '', ['LBody', '', [0, 'Water']]], ['LI', '', ['LBody', '', [0, 'Soap']]]],
  ['Table', '', ['TR', '', ['TH', '/A << /O /Table /Scope /Column >>', [0, 'Part']], ['TH', '/A << /O /Table /Scope /Column >>', [0, 'Price']]], ['TR', '', ['TD', '', [0, 'Brush']], ['TD', '', [0, '12 euro']]]],
  ['H2', '', [1, 'Repair']],
  ['P', '', [1, 'Call us before you open it.']],
  ['H2', '', [2, 'Prices for dealers']],
]];
test('files to listen to', async () => {
  const out = process.env.LISTEN_TO!;
  mkdirSync(out, { recursive: true });
  const before = tagged(GUIDE, { pages: 3, catalog: '/Lang (en) /ViewerPreferences << /DisplayDocTitle true >>' });
  const after = await put({ a: before }, [['a', 1], ['a', 0]]);
  const doc = await PDFDocument.load(after);
  for (const key of ['StructTreeRoot', 'MarkInfo']) doc.catalog.delete(PDFName.of(key));
  for (const [name, bytes] of Object.entries({ before, after, old: await doc.save() })) writeFileSync(`${out}/${name}.pdf`, bytes);
});
