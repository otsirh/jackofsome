import { expect, rawPdf, stream, test, type Look, type Page, type Site, type Stream, type TestFile } from '@jackofsome/e2e';
import { linesInFile, linesOnScreen, type Part, type Row } from './lines.ts';

// Many forms have a cell for each letter of a number, a date or a name. A letter is what a person counts as one: with its accents,
// and in India with those that it is joined to. What is seen, what goes in and what the file shows have to agree on that.

const CELLS = 10;
/** The fields stand one below the other. How large a cell is, how far apart they are, and where the first one begins, in points. */
const [CELL, HEIGHT, ROW] = [20, 18, 24];
const [LEFT, TOP, WIDTH] = [50, 20, 300];

/** A page with these fields of ten cells. `says` is what else the file has about one of them, and `more` is what that names. */
function form(fields: { name: string; says?: string }[], more: Record<number, string | Stream> = {}): TestFile {
  const height = 2 * TOP + fields.length * ROW;
  const all = fields.map((_, index) => `${10 + index} 0 R`).join(' ');
  const made = fields.map(({ name, says = '' }, index) => {
    const top = height - TOP - index * ROW;
    const place = `/Rect [${LEFT} ${top - HEIGHT} ${LEFT + CELLS * CELL} ${top}]`;
    return [10 + index, `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /Ff ${1 << 24} /MaxLen ${CELLS} /T (${name}) ${place} ${says} >>`];
  });
  return rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${all}] /DA (/Helv 12 Tf 0 g) >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${height}] /Annots [${all}] >>`,
    ...more,
    ...Object.fromEntries(made),
  });
}

async function open(page: Page, site: Site, file: TestFile): Promise<void> {
  // The page is seen as a whole.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await site.open('/pdf-sign');
  await site.drop(file);
}

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const save = (page: Page, site: Site) => site.download(page.getByRole('button', { name: 'Download PDF' }));
/** With the accents by themselves, as names come from a Mac. */
const inParts = (text: string) => text.normalize('NFD');

/** A text in each script that there is a font for, and which cells it fills. Some fields of a form begin in the middle or end on the right. */
const SCRIPTS: [name: string, text: string, cells: string, side?: 1 | 2][] = [
  ['Bulgarian', inParts('Николай Ив'), 'xxxxxxx xx'],
  ['Vietnamese', inParts('Nguyễn Ý'), 'xxxxxx x  '],
  ['Greek', inParts('Άννα'), '   xxxx   ', 1],
  ['Hebrew', 'שלום 123', 'xxx xxxx  '],
  ['Arabic', 'محمد علي', '  xxx xxxx', 2],
  ['Hindi', 'नमस्ते जी', 'xxx x     '],
  ['Bengali', 'স্ত্রী ও', 'x x       '],
  ['Punjabi', 'ਸ੍ਰੀ ਗੁਰੂ', 'x xx      '],
  ['Gujarati', 'શ્રી ગુજરાત', 'x xxxx    '],
  ['Tamil', 'நிகழ்ச்சி க்ஷ', 'xxxxx x   '],
  ['Telugu', 'స్త్రీ శక్తి', 'x xx      '],
  ['Kannada', 'ಕ್ಷಮಾ', 'xx        '],
  ['Malayalam', 'അമ്മ', 'xx        '],
  ['Sinhala', 'ශ්\u200dරී ලංකා', 'x xx      '],
  ['Thai', 'น้ำใจ', 'xxx       '],
  ['Lao', 'ນ້ຳໃຈ', 'xxx       '],
  ['Khmer', 'ខ្មែរ', 'xx        '],
  ['Georgian', 'თბილისი', ' xxxxxxx  ', 1],
  ['Armenian', 'Երևան', '     xxxxx', 2],
  ['Amharic', 'አዲስ', 'xxx       '],
  ['Chinese', '北京市', 'xxx       '],
  ['Korean', inParts('서울'), 'xx        '],
];

/** Each cell of each row. */
const parts: Part[] = SCRIPTS.flatMap(([name], row) => Array.from({ length: CELLS }, (_, cell) =>
  ({ name: `${name}, cell ${cell + 1}`, box: { x: LEFT + cell * CELL, y: TOP + row * ROW, width: CELL, height: HEIGHT } })));

/** How far what is dark goes to each side of a cell. Some letters have a part that stands by itself. */
const inkOf = (rows: Row[]) => ({
  left: Math.min(...rows.map(({ left }) => left)),
  right: Math.max(...rows.map(({ right }) => right)),
  top: rows[0]!.top,
  bottom: rows.at(-1)!.bottom,
});

test('every letter has a cell of its own, in every script, and in the file it is where it was seen', async ({ page, site, looks }) => {
  test.slow();
  await open(page, site, form(SCRIPTS.map(([name, , , side = 0]) => ({ name, says: `/Q ${side}` }))));
  for (const [name, text] of SCRIPTS) await field(page, name).fill(text);
  for (const [name, text] of SCRIPTS) await expect(field(page, name)).toHaveValue(text);
  await field(page, 'Korean').blur();
  await page.mouse.move(1, 1);
  // First the file: it waits for its fonts, and from then on the screen has them too.
  const saved = await save(page, site);
  const [seen, written] = [await linesOnScreen(page, looks, parts, WIDTH), await linesInFile(looks, saved, parts)];
  for (const [row, [name, , cells]] of SCRIPTS.entries()) {
    const [here, there] = [seen, written].map((all) => all.slice(row * CELLS, (row + 1) * CELLS)) as [Row[][], Row[][]];
    const filled = (all: Row[][]) => all.map((rows) => (rows.length > 0 ? 'x' : ' ')).join('');
    expect.soft(filled(here), `The cells of ${name} that are filled on the screen`).toBe(cells);
    expect.soft(filled(there), `The cells of ${name} that are filled in the file`).toBe(cells);
    for (const [cell, rows] of here.entries()) {
      if (rows.length > 0 && there[cell]!.length > 0) expect.soft(inkOf(there[cell]!), `The letter in cell ${cell + 1} of ${name}`).toBeNear(inkOf(rows), 1.2);
    }
  }
});

test('as many letters go in as there are cells, whatever they are made of and whichever way they come', async ({ page, site }) => {
  await open(page, site, form([{ name: 'name' }]));
  const name = field(page, 'name');
  await name.focus();
  // Two characters each time.
  for (let count = 0; count < CELLS + 2; count++) await page.keyboard.insertText(inParts('й'));
  await expect(name).toHaveValue(inParts('й').repeat(CELLS));
  // A full field takes no more, and nothing is pushed out at its end.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('a');
  await expect(name).toHaveValue(inParts('й').repeat(CELLS));
  expect(await name.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([18, 18]);
  // For Undo what had no room has never been there.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveValue('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(name).toHaveValue(inParts('й').repeat(CELLS));

  await name.fill('Иво');
  await name.evaluate((input: HTMLInputElement) => {
    input.focus();
    input.setSelectionRange(0, 0);
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Мария-Йоана '.normalize('NFD'));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    // What the page does not take, a browser puts in as it is.
    if (input.dispatchEvent(event)) document.execCommand('insertText', false, clipboardData.getData('text/plain'));
  });
  await expect(name).toHaveValue(`${inParts('Мария-Й')}Иво`);

  // What an input method suggests is its own, also if it is too long.
  await name.fill('Токио: ');
  await site.compose('n', 'にほんご');
  await expect(name).toHaveValue('Токио: にほんご');
  await site.compose('Enter', 'にほんご');
  await expect(name).toHaveValue('Токио: にほん');
});

test('a text that is dragged into a field with cells goes there if they are enough for its letters', async ({ page, site }) => {
  await open(page, site, form([{ name: 'first' }, { name: 'second' }]));
  const [first, second] = [field(page, 'first'), field(page, 'second')];
  // Five letters in nine characters, of which no browser makes fewer on the way.
  await first.fill('नमस्ते जी');
  await second.fill('12345');
  await site.dragText(first, 'नमस्ते जी', second);
  await expect(second).toHaveValue('नमस्ते जी12345');
  await expect(first).toHaveValue('');
  // Here they are not enough for all of it, and so it stays where it was as well.
  await first.fill('1234567');
  await site.dragText(second, 'नमस्ते जी', first);
  await expect(first).toHaveValue('नमस्ते1234567');
  await expect(second).toHaveValue('नमस्ते जी12345');
});

test('a click puts the cursor beside the letter that is seen there', async ({ page, site }) => {
  /** The cell that is clicked, near the side where its letter begins, and how much of the text comes before that. */
  const clicks: [name: string, cell: number, before: string][] = [
    ['Bulgarian', 9, inParts('Николай ')], ['Hebrew', 6, 'של'], ['Arabic', 5, 'محمد '], ['Hindi', 5, 'नमस्ते '], ['Punjabi', 4, 'ਸ੍ਰੀ ਗੁ'], ['Tamil', 7, 'நிகழ்ச்சி '],
    ['Kannada', 2, 'ಕ್ಷ'], ['Malayalam', 2, 'അ'], ['Sinhala', 4, 'ශ්\u200dරී ලං'], ['Thai', 2, 'น้ำ'], ['Lao', 3, 'ນ້ຳໃ'], ['Khmer', 2, 'ខ្មែ'], ['Georgian', 5, 'თბი'],
  ];
  const used = SCRIPTS.filter(([name]) => clicks.some(([other]) => other === name));
  await open(page, site, form(used.map(([name, , , side = 0]) => ({ name, says: `/Q ${side}` }))));
  for (const [name, text] of used) await field(page, name).fill(text);
  for (const [name, cell, before] of clicks) {
    const fromRight = name === 'Hebrew' || name === 'Arabic';
    await site.clickAt(field(page, name), [(cell - (fromRight ? 0.25 : 0.75)) * CELL, HEIGHT / 2], CELLS * CELL);
    expect.soft(await field(page, name).evaluate((input: HTMLInputElement) => input.value.slice(0, input.selectionStart!)), `What is before the cursor in ${name}`).toBe(before);
  }
});

test('a text that is longer than its field can be gone through to its end', async ({ page, site, looks }) => {
  /** Twelve narrow letters and two wide ones, in which cells the last two are in the end, and the keys that go back and forth there. */
  const texts = [
    { name: 'English', text: 'iiiiiiiiiiiiWW', last: [CELLS - 2, CELLS - 1], keys: ['ArrowLeft', 'ArrowRight'] },
    { name: 'Hebrew', text: 'יייייייייייישש', last: [0, 1], keys: ['ArrowRight', 'ArrowLeft'] },
  ];
  const inFile = (text: string) => `<feff${Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;
  await open(page, site, form(texts.map(({ name, text }) => ({ name, says: `/V ${inFile(text)}` }))));
  for (const { name, text, last, keys } of texts) {
    const box = field(page, name);
    await expect(box).toHaveValue(text);
    /** Which of the cells have a wide letter. */
    const wide = async () => {
      const look = await looks.screen(box);
      const cell = look.width / CELLS;
      return Array.from({ length: CELLS }, (_, index) => index).filter((index) => {
        const inside = { x: Math.round(index * cell) + 3, y: 3, width: Math.floor(cell) - 6, height: look.height - 6 };
        return (look.part(inside).find('#000000', 110)?.width ?? 0) > cell / 4;
      });
    };
    expect(await wide(), `The wide letters that are seen of the ${name} text at first`).toEqual([]);
    await box.evaluate((input: HTMLInputElement) => {
      input.focus();
      input.setSelectionRange(14, 14);
    });
    // Safari does not go to a cursor that a test has put there, but it follows the keys.
    for (const key of keys) await page.keyboard.press(key);
    await expect.poll(wide, `The wide letters that are seen at the end of the ${name} text`).toEqual(last);
    // In the finished file there are the first ten. But the field still holds all of it.
    await expect(box).toHaveValue(text);
  }
});

test('the lines between the cells stay where they were when a field is filled in', async ({ page, site, looks }) => {
  const width = CELLS * CELL;
  const lines = Array.from({ length: CELLS - 1 }, (_, index) => `${(index + 1) * CELL} 0 m ${(index + 1) * CELL} ${HEIGHT} l S`).join(' ');
  /** What Acrobat draws: a ground, a frame in a style of its own, the lines, and the letters that were there before. */
  const styles = {
    solid: `0 0 1 RG 1 w .5 .5 ${width - 1} ${HEIGHT - 1} re S ${lines}`,
    dashed: `0 0 1 RG 1 w [3 3] 0 d .5 .5 ${width - 1} ${HEIGHT - 1} re S ${lines}`,
    beveled: `.5 .5 1 rg 1 1 ${width - 2} 2 re f 0 0 1 RG 1 w .5 .5 ${width - 1} ${HEIGHT - 1} re S ${lines}`,
    inset: `.7 .7 1 rg 1 ${HEIGHT - 3} ${width - 2} 2 re f 0 0 1 RG 1 w .5 .5 ${width - 1} ${HEIGHT - 1} re S ${lines}`,
    underlined: `0 0 1 RG 1 w 0 .5 m ${width} .5 l S ${lines}`,
  };
  const entries = Object.entries(styles);
  const file = form(
    entries.map(([name], index) => ({ name, says: `/V (000000) /MK << /BC [0 0 1] >> /BS << /W 1 /S /${name[0]!.toUpperCase()} >> /AP << /N ${4 + index} 0 R >>` })),
    Object.fromEntries(entries.map(([, drawing], index) =>
      [4 + index, stream(`q .9 1 .9 rg 0 0 ${width} ${HEIGHT} re f ${drawing} Q /Tx BMC q BT 1 0 0 rg /F 12 Tf 5 5 Td (000000) Tj ET Q EMC`, `/Type /XObject /Subtype /Form /BBox [0 0 ${width} ${HEIGHT}] /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>`)])),
  );
  await open(page, site, file);
  for (const [name] of entries) await field(page, name).fill('Иво');
  const scale = 3;
  const [before, after] = [await looks.pdf(file, { scale }), await looks.pdf(await save(page, site), { scale })];
  for (const [row, [name]] of entries.entries()) {
    /** Cells of this field in both pictures, from one to the other. */
    const cells = (first: number, last: number) => {
      const box = { x: (LEFT + (first - 1) * CELL) * scale, y: (TOP + row * ROW) * scale, width: (last - first + 1) * CELL * scale, height: HEIGHT * scale };
      return [before.part(box), after.part(box)] as const;
    };
    const [was, is] = cells(7, CELLS);
    expect.soft(is.find('#0000ff', 60), `The lines of the ${name} field`).not.toBeNull();
    expect.soft(is, `The empty cells of the ${name} field`).toLookLike(was, { within: 24, except: 0.01 });
    // Its letters are ours now, and there is nothing left of the others.
    const [old, now] = cells(1, 6);
    expect(old.find('#ff0000', 60)).not.toBeNull();
    expect.soft(now.find('#ff0000', 120), `The letters that the ${name} field had before`).toBeNull();
    for (const [index, letter] of [cells(1, 1), cells(2, 2), cells(3, 3), cells(4, 4)].entries()) {
      const ink = letter[1].part({ x: 9, y: 9, width: CELL * scale - 18, height: (HEIGHT - 6) * scale }).find('#000000', 60);
      expect.soft(ink !== null, `Whether there is a letter in cell ${index + 1} of the ${name} field`).toBe(index < 3);
    }
    // Between two letters the line is the same as between two empty cells.
    const [beside, alone] = [cells(2, 2), cells(8, 8)].map(([, look]) => look.part({ x: 0, y: 0, width: 3, height: look.height })) as [Look, Look];
    expect.soft(beside, `The line before the second letter of the ${name} field`).toLookLike(alone);
  }
});
