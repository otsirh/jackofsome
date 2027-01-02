/**
 * Goes through every tool as somebody does who does not see the screen, for the workflow `aloud` on GitHub. Only on Windows:
 *
 *   node packages/e2e/src/tryAloud.ts chromium      or firefox
 *
 * NVDA reads the page aloud and gets the keys, and keeps what it says in a log. Each step names what has to be heard of it. Besides
 * that nothing may be heard twice, and the keyboard has to be on something. Whoever listens gets lost otherwise.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, type Page } from '@playwright/test';
import { fileType, type TestFile } from './files.ts';
import { pdf } from './samples/pdf.ts';
import { png, quarters } from './samples/pictures.ts';
import { invoice } from './samples/scriptedForm.ts';
import { sumForm } from './samples/sumForm.ts';

/**
 * No lock file knows NVDA, because it is no package: guidepup fetches it from its releases. This is the one that was listened to on
 * 2027-01-02. With another version of guidepup, its page of releases and a look at what it says have to come first.
 */
const NVDA = { version: '0.2.1-2026.3.2', checksum: '870e6db7d4b81996907f8f84ca6e546c52a72796bbc2273c7c2ed541d4cdc00d' };
const fetched = readFileSync(join(process.env.LOCALAPPDATA!, 'guidepup/nvda/all', NVDA.version, `guidepup-nvda-${NVDA.version}.zip`));
if (createHash('sha256').update(fetched).digest('hex') !== NVDA.checksum) throw new Error('This is not the NVDA that is meant');

// From a lock file of its own, which `npm ci --prefix packages/e2e/aloud` installs.
const { nvda, WindowsKeyCodes, WindowsModifiers } = createRequire(import.meta.url)('../aloud/node_modules/@guidepup/guidepup');
const LOG = join(tmpdir(), 'nvda.log');
/** What the browser says of its own window, as of a download, and NVDA of the part of the page that the keyboard comes to. Both do so twice at times. */
const OUTSIDE = /Chrome for Testing|Nightly|dialog|landmark|tab control|tab selected/;
const silent = { capture: false };
const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

let read = 0;
/** All that was said since this was asked the last time. */
function heard(): string[] {
  const log = readFileSync(LOG, 'utf8');
  const fresh = log.slice(read);
  read = log.length;
  return fresh.split('\n').filter((line) => line.startsWith('Speaking [')).map((line) => {
    const words = line.replace(/\w+Command\s*\([^)]*\)/g, '').matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g);
    return [...words].map(([, one, other]) => one ?? other).join(' ').replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
}
/** Until nothing more has been said for a while. */
async function untilQuiet(still = 1800, most = 25_000): Promise<void> {
  const end = Date.now() + most;
  for (let [length, since] = [-1, Date.now()]; Date.now() < end && Date.now() - since < still; await pause(200)) {
    const now = readFileSync(LOG, 'utf8').length;
    if (now !== length) [length, since] = [now, Date.now()];
  }
}

type Act = (page: Page) => Promise<unknown>;
/** What is done, and what has to be heard of it. */
type Step = [what: string, act: Act, ...heard: RegExp[]];

const keys = (key: string, times = 1): Act => async () => {
  for (let time = 0; time < times; time++) {
    await nvda.press(key, silent);
    await pause(300);
  }
};
const type = (text: string): Act => async () => {
  for (const letter of text) {
    await nvda.press(letter, silent);
    await pause(60);
  }
};
/** Goes to it first. What is said of that belongs to no step. */
const press = (name: string | RegExp, role: 'button' | 'tab' = 'button'): Act => async (page) => {
  await page.getByRole(role, { name, exact: true }).first().focus();
  await untilQuiet(700, 4000);
  heard();
  await nvda.press('Enter', silent);
};
const into = (name: string | RegExp): Act => (page) => page.getByLabel(name, { exact: true }).first().focus();
/** Writes into a field, and leaves it with this key. */
const write = (name: string, text: string, leave = 'Tab'): Act => async (page) => {
  await page.getByRole('textbox', { name, exact: true }).fill('');
  await type(text)(page);
  await untilQuiet(700, 4000);
  heard();
  await nvda.press(leave, silent);
};
const choose = (...files: TestFile[]): Act => async (page) => {
  const picker = page.waitForEvent('filechooser');
  await press(/^(Choose|Another) /)(page);
  await (await picker).setFiles(files.map((file) => ({ name: file.name, mimeType: fileType(file), buffer: Buffer.from(file.bytes) })));
};
/** The keys have to get to the page, and move what the keyboard is on. */
const moves = (key: string, times: number): Act => async (page) => {
  const place = () => page.evaluate(() => JSON.stringify(document.activeElement!.getBoundingClientRect()));
  const before = await place();
  await keys(key, times)(page);
  if ((await place()) === before) throw new Error('it has not moved');
};

const picture = (name: string) => png(name, 400, 300, quarters('#cc2222', '#22cc22', '#2222cc', '#cccc22'));
const letter = await pdf('letter.pdf', ['First', 'Second', 'Third']);
const broken: TestFile = { name: 'broken.pdf', bytes: Buffer.from('%PDF-1.7 and nothing else') };

const TOOLS: Record<string, Step[]> = {
  annotate: [
    ['a picture is chosen', choose(await picture('photo.png')), /photo\.png tool bar/],
    ['"Box"', press('Box'), /^Drag around a part of the image\. Without a mouse, press Enter/],
    ['once more', keys('Enter'), /^Box The arrow keys move it/],
    ['the arrow to the right', moves('ArrowRight', 3)],
    ['Tab', keys('Tab'), /Top left corner button/],
    ['the arrow down', moves('ArrowDown', 2)],
    ['Undo', press('Undo'), /^Undone/],
    ['"Copy"', press('Copy'), /^Copied/],
  ],
  diff: [
    ['the old text', async (page) => { await into('Old version')(page); await page.keyboard.insertText('Rent: 500\nSigned'); }, /Old version edit/],
    ['the new one', async (page) => { await into('New version')(page); await page.keyboard.insertText('Rent: 550\nSigned'); }, /^1 line changed/],
    ['"Swap"', press('Swap'), /^Swapped/],
  ],
  json: [
    ['a text with a mistake', async (page) => { await into('JSON')(page); await page.keyboard.insertText('{"name": "Ivan",}'); }, /extra comma after the last item/],
    ['one without', async (page) => { await page.getByLabel('JSON', { exact: true }).fill('{"name": "Ivan"}'); }, /^Valid JSON/],
    ['"Copy"', press('Copy'), /^Copied/],
  ],
  'pdf-compress': [
    ['a PDF is chosen', choose(letter), /edit/],
    ['a size that is large enough', type('5'), /already small enough/],
  ],
  'pdf-pages': [
    ['a PDF is chosen', choose(letter), /letter\.pdf tool bar|Page 1/],
    ['a page is turned', press('Rotate: Page 1'), /^Turned to the right/],
    ['a page is deleted', press('Delete: Page 3'), /^Deleted/, /Delete: Page 2/],
    ['"Undo"', press('Undo'), /^Undone/],
    ['a page is chosen', press(/^Page 1/), /^Selected: 1/],
  ],
  'pdf-redact': [
    ['a PDF is chosen', choose(letter), /letter\.pdf tool bar/],
    ['"Box"', press('Box'), /^Box The arrow keys move it/],
    ['the arrow down', moves('ArrowDown', 2)],
    ['Tab', keys('Tab'), /Top left corner button/],
    ['the arrow to the left', moves('ArrowLeft', 2)],
    ['"Download PDF"', press('Download PDF'), /^Downloaded and checked/],
  ],
  'pdf-sign': [
    ['a form is chosen', choose(sumForm('form.pdf')), /form\.pdf tool bar/],
    ['"Signature"', press('Signature'), /Your signature dialog/],
    ['"Type"', press('Type', 'tab'), /Name edit/],
    ['a name', type('Ivan')],
    ['the first handwriting', keys('Tab'), /Handwriting 1: Ivan toggle button/],
    ['the second one', keys('Tab'), /Handwriting 2: Ivan toggle button/],
    ['"Place signature"', press('Place signature'), /^Signature The arrow keys move it/],
    ['the arrow up', moves('ArrowUp', 2)],
    ['Delete', keys('Delete'), /^Deleted/],
    ['"Another file"', press('Another file'), /Choose a PDF button/],
    ['an invoice is chosen', choose(invoice()), /invoice\.pdf tool bar/],
    ['a quantity', write('quantity', '2'), /price edit/],
    ['a price', write('price', '10'), /quantity2 edit/, /all: 24\.00/],
    ['a price that is no number', write('price', 'ten'), /does not accept[\s\S]*price/],
    ['and another one', write('price2', 'two', 'Shift+Tab'), /does not accept[\s\S]*price2/],
    ['"Another file" again', press('Another file'), /Choose a PDF button/],
    ['a PDF that is broken', choose(broken), /damaged|broken|cannot be/i],
    ['one that is locked', choose(await pdf('locked.pdf', ['Contract'], { password: 'open' })), /password/i],
    ['a wrong password', async (page) => { await into('Password')(page); await type('wrong')(page); heard(); await nvda.press('Enter', silent); }, /password/i],
  ],
  resize: [
    ['two pictures are chosen', choose(await picture('one.png'), await picture('two.png')), /B, now \d/],
    ['"PNG"', press('PNG'), /pressed/, /B, now \d/],
    ['one is taken off', press('Remove: two.png'), /B, now \d/, /one\.png/],
  ],
};

const browserName = process.argv[2] as 'chromium' | 'firefox';
const server = spawn(process.execPath, [join(import.meta.dirname, 'serve.ts')], { stdio: ['pipe', 'pipe', 'inherit'] });
const site = await new Promise<string>((found) => {
  let all = '';
  server.stdout.on('data', (some) => {
    all += some;
    const address = /Serving the site at (\S+)/.exec(all);
    if (address) found(address[1]!);
  });
});
const browser = await { chromium, firefox }[browserName].launch({ headless: false });
await nvda.start({ capture: false, settings: { general: { loggingLevel: 'IO' } } });
await pause(3000);

/** A window that comes to the front for the browser does not always do so for the system, which gives the keys to another one. */
async function bringToFront(page: Page): Promise<void> {
  await page.bringToFront();
  for (let time = 0; time < 12; time++) {
    await nvda.perform(nvda.keyboardCommands.reportTitle, { capture: 'initial' });
    if (/jackofsome/i.test(await nvda.lastSpokenPhrase())) return;
    await nvda.perform({ keyCode: [WindowsKeyCodes.Escape], modifiers: [WindowsModifiers.Alt] }, silent);
    await pause(600);
  }
  throw new Error('The browser did not come to the front');
}

/** Goes through one tool. Returns what was not as it has to be. */
async function goThrough(tool: string, steps: Step[]): Promise<string[]> {
  const wrong: string[] = [];
  const context = await browser.newContext({ locale: 'en-US', viewport: null });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  // Whether the work may be left that is in no file.
  page.on('dialog', (question) => void question.accept());
  try {
    await page.goto(new URL(tool, site).href);
    await page.locator('main button, main textarea').first().waitFor();
    await bringToFront(page);
    for (const [what, act, ...expected] of steps) {
      await untilQuiet(700, 4000);
      heard();
      const miss = await act(page).then(() => null, (error: Error) => error.message.split('\n')[0]!);
      await untilQuiet();
      const said = heard();
      console.log(`  ${what}: ${said.map((words) => `“${words.slice(0, 200)}”`).join(' ') || '—'}`);
      const own = said.filter((words) => words.length > 5 && !OUTSIDE.test(words));
      const isLost = await page.evaluate(() => document.activeElement === document.body);
      wrong.push(...[
        miss,
        ...expected.filter((words) => !said.some((one) => words.test(one))).map((words) => `${words} was not heard`),
        ...new Set(own.filter((words, index) => own.indexOf(words) !== index).map((words) => `heard twice: “${words.slice(0, 200)}”`)),
        isLost && 'the keyboard is on nothing',
      ].filter(Boolean).map((problem) => `${tool}, ${what}: ${problem}`));
    }
  } catch (error) {
    wrong.push(`${tool}: ${String(error).split('\n')[0]}`);
  }
  await context.close();
  return wrong;
}

for (const [tool, steps] of Object.entries(TOOLS)) {
  console.log(`\n${tool}`);
  let wrong = await goThrough(tool, steps);
  // Now and then a key or a word is lost between three programs. What is wrong with the site is wrong the second time as well.
  if (wrong.length > 0) {
    console.log(['not as it should be, so once more:', ...wrong].join('\n    '));
    wrong = await goThrough(tool, steps);
  }
  for (const problem of wrong) console.log(`::error::${problem}`);
  if (wrong.length > 0) process.exitCode = 1;
}
await nvda.stop();
await browser.close();
server.stdin.end();
process.exit();
