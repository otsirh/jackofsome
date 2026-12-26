import { isFolder } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { dropped, empty, type Content } from '../../../packages/kit/test/dropped.ts';
import { handOut } from '../src/handOut.ts';

const PDF = '%PDF-1.7\n';
const PDF_TOOLS = ['pdf-compress', 'pdf-pages', 'pdf-redact', 'pdf-sign'];

/** The home page's answer: the tools, and what they are given, or why there is none. */
async function answer(contents: { [name: string]: Content }) {
  const { files, tools, problem } = await handOut(dropped(contents));
  return problem ?? { tools: tools.map(({ id }) => id).sort(), files: files.map(({ name }) => name) };
}

test('a folder is handed, as it is, to the tools that open several of the files in it', async () => {
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.png': '', 'notes.txt': '' } })).toEqual({ tools: ['pdf-pages', 'resize'], files: ['Holiday'] });
  expect(await answer({ Papers: { 'a.pdf': PDF, Older: { 'b.pdf': PDF }, 'c.docx': '' } })).toEqual({ tools: ['pdf-compress', 'pdf-pages'], files: ['Papers'] });
  // A ticket among the photos does not decide for the person.
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '', 'ticket.pdf': PDF } })).toEqual({ tools: ['pdf-pages', 'resize'], files: ['Holiday'] });

  const given = dropped({ Holiday: { 'a.jpg': '', 'b.jpg': '' } });
  const { files } = await handOut(given);
  expect(files[0]).toBe(given[0]);
  expect(isFolder(files[0]!)).toBe(true);
});

test('the person is asked about one folder by its name, and about several by how many files are in them', async () => {
  const askedAbout = async (contents: { [name: string]: Content }) => {
    const { files, count = files.length } = await handOut(dropped(contents));
    return count === 1 ? files[0]!.name : count;
  };
  expect(await askedAbout({ Holiday: { 'a.jpg': '', 'b.jpg': '' } })).toBe('Holiday');
  expect(await askedAbout({ Holiday: { 'a.jpg': '', 'b.jpg': '' }, Garden: { 'c.jpg': '', 'film.mov': '' } })).toBe(3);
});

test('a folder with a single file for us stands for that file', async () => {
  expect(await answer({ Contract: { 'contract.pdf': PDF, 'draft.docx': '' } })).toEqual({ tools: PDF_TOOLS, files: ['contract.pdf'] });
  expect(await answer({ Contract: { Signed: { scan: PDF } } })).toEqual({ tools: PDF_TOOLS, files: ['scan'] });
  expect(await answer({ Holiday: { 'a.jpg': '', 'film.mov': '' } })).toEqual({ tools: ['annotate', 'resize'], files: ['a.jpg'] });
});

test('two texts in a folder are compared, as if they had been dropped by themselves', async () => {
  expect(await answer({ Versions: { 'v10.txt': '', 'v9.txt': '' } })).toEqual({ tools: ['diff'], files: ['v9.txt', 'v10.txt'] });
  // Beside photos they are not what the folder is about.
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '', 'one.txt': '', 'two.txt': '' } })).toEqual({ tools: ['pdf-pages', 'resize'], files: ['Holiday'] });
});

test('of a folder and files together, a tool has to open something of each', async () => {
  expect(await answer({ Annexes: { 'a.pdf': PDF }, 'contract.pdf': PDF })).toEqual({ tools: ['pdf-compress', 'pdf-pages'], files: ['Annexes', 'contract.pdf'] });
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '' }, 'contract.pdf': PDF })).toEqual({ tools: ['pdf-pages'], files: ['Holiday', 'contract.pdf'] });
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '' }, 'letter.docx': '' })).toEqual({ reason: 'word', name: 'letter.docx' });
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '' }, 'film.mp4': '\0' })).toEqual({ reason: 'unsupportedTogether' });
});

test('what is wrong with a folder is said, and of several it is named', async () => {
  expect(await answer({ Empty: {} })).toEqual({ reason: 'nothing' });
  expect(await answer({ Letters: { 'a.docx': '', 'b.docx': '' } })).toEqual({ reason: 'nothing' });
  expect(await answer({ Notes: empty(['a.txt', 'b.txt', 'c.txt']) })).toEqual({ reason: 'unsupportedTogether' });
  const disk = { 'a.jpg': '', projects: empty(Array.from({ length: 6000 }, (_, index) => `${index}.js`)) };
  expect(await answer({ Disk: disk })).toEqual({ reason: 'tooMany' });
  expect(await answer({ Holiday: { 'a.jpg': '', 'b.jpg': '' }, Disk: disk })).toEqual({ reason: 'tooMany', name: 'Disk' });
  expect(await answer({ 'a.pdf': PDF, Empty: {} })).toEqual({ reason: 'nothing', name: 'Empty' });
});
