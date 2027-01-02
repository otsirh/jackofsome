import { expect } from 'vitest';
import { drawnFont } from '../../../packages/e2e/src/samples/drawnFont.ts';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/image/test/files.ts';
import { any, promise, type Next } from '../../../packages/kit/test/promise.ts';
import { changedDots, changes, FEW, letErrorsGo, LINE, LINES, openIt, OWN, rich, show, turnedDown } from '../../../packages/pdf/test/rich.ts';
import { alsoPictures, loadOriginal, redact, type Picture } from '../src/engine/redact.ts';
import { download, redOn } from './download.ts';

letErrorsGo();

const PHOTO = jpeg({ width: 20, height: 20 });

promise('nothing of a page with a box is in the finished file, nor what is under the box and out of sight on another page, and the rest looks as before', {
  rounds: 200,
  make: (next) => {
    const hasLines = next(2) === 1;
    // The last page lies on its side, and its line is somewhere else.
    const page = next(hasLines ? 2 : 3);
    return { wrong: changes(next), hasLines, page, box: hasLines && next(2) === 1 ? LINE : { x: next(150), y: next(150), width: 1 + next(150), height: 1 + next(60) } };
  },
  keep: async ({ wrong, hasLines, page, box }) => {
    const bytes = rich(wrong, hasLines);
    const before = await show(bytes);
    // The tool opens no file in which it cannot show a page.
    if (!before?.pages[page] || !before.pages.every(Boolean)) return;
    const task = openIt(bytes);
    try {
      const shown = await task.promise;
      const original = await loadOriginal({ bytes, password: null, pages: before.refs }).catch(turnedDown(wrong));
      if (!original) return;
      const others = await alsoPictures(original, shown, new Map([[page, [box]]]));
      const pictures = new Map<number, Picture>([page, ...others].map((index) => {
        const { width, height } = before.pages[index]!;
        return [index, { width, height, parts: [{ bytes: PHOTO, x: 0, y: 0, width, height }] }];
      }));
      const made = await redact(original, pictures).catch(turnedDown(wrong));
      if (!made) return;
      const after = (await show(made))!;
      expect(after.pages.length).toBe(before.pages.length);
      for (const [index, now] of after.pages.entries()) {
        const old = before.pages[index]!;
        expect([now!.width, now!.height]).toEqual([old.width, old.height]);
        if (pictures.has(index)) expect(now!.text).toBe('');
        else expect([now!.text, changedDots(old, now!) <= FEW]).toEqual([old.text, true]);
      }
      const inside = unpackPdf({ bytes: made });
      const isElsewhere = (word: string) => before.pages.some((other, index) => !pictures.has(index) && other!.text.includes(word));
      // A wrong reference can make something of one page a part of another one. What is written there is seen there.
      const gone = wrong.some(({ is }) => is.endsWith(' R')) ? OWN[page]!.slice(0, 1).filter((word) => !isElsewhere(word)) : [...pictures.keys()].flatMap((index) => OWN[index]!);
      // The other pages have that line in them, too, and nobody sees it there.
      if (hasLines && box === LINE && wrong.length === 0) gone.push(LINES[page]!);
      expect(gone.filter((word) => inside.includes(word))).toEqual([]);
      // Nobody can see in the tool what the bookmarks say, so they stay behind.
      if (wrong.length === 0) expect(inside).not.toMatch(/TITLETWO|\/Outlines/);
    } finally {
      await task.destroy();
    }
  },
});

type Objects = Parameters<typeof rawPdf>[1];

const FIGURES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** What a page says something with: letters as ever, little pictures, or variants that only their names or a table tell of. */
const FONTS = ['plain', 'pictures', 'variants', 'table'] as const;
/** Where a page can have it. In the last one the edge of the page goes through the line. */
const PLACES = ['page', 'form', 'form that was outside before', 'pattern', 'mask', 'signature', 'stamp', 'edge'] as const;

/** One way for a page to show a few letters, all of them in red. */
const wayToShow = (next: Next) => ({
  place: any(next, PLACES), font: any(next, FONTS), size: 9 + next(10), turned: any(next, [0, 90, 180, 270, 20]), dots: any(next, [1, 0.01, 0.001, -0.01]), levels: 1 + next(3), scale: any(next, [1, 0.5, 2]),
});

/** A page that shows them like that, in objects from this number on. */
function pageWith(says: string, { place, font, size, turned, dots, levels, scale }: ReturnType<typeof wayToShow>, first: number): Objects {
  const [contents, form, lying, look, own, table] = [1, 2, 7, 8, 10, 30].map((number) => first + number) as [number, number, number, number, number, number];
  const letters = Array.from(says);
  const isNumber = /\d/.test(says);
  const nameOf = (letter: string) => (font === 'pictures' ? letter : isNumber ? `${FIGURES[Number(letter)]}oldstyle` : `${letter}small`);
  const isDrawn = font === 'pictures' || font === 'variants';
  const fonts: Objects = isDrawn
    ? drawnFont(says, own, { matrix: `${Math.abs(dots)} 0 0 ${dots} 0 0`, nameOf })
    : {
      [own]: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding ${font === 'table' ? `/ToUnicode ${table} 0 R` : ''} >>`,
      // A small capital has the number of its small letter there.
      [table]: stream(`1 begincodespacerange <00> <ff> endcodespacerange ${letters.length} beginbfchar ${letters.map((letter) => {
        const code = letter.charCodeAt(0);
        return `<${code.toString(16)}> <f7${(isNumber ? code : code + 32).toString(16)}>`;
      }).join(' ')} endbfchar`),
    };
  const resources = `/Font << /F1 ${own} 0 R >>`;

  // The font is as large as that in which a letter of 70 dots has the height of any other.
  const fontSize = isDrawn ? size / 100 / Math.abs(dots) : size;
  const angle = place === 'edge' ? 0 : turned * Math.PI / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const upright = isDrawn && dots < 0 ? -1 : 1;
  const line = [cos, sin, -sin * upright, cos * upright, 150 - 60 * cos, 150 - 60 * sin].map((value) => value.toFixed(4)).join(' ');
  const draws = `1 0 0 rg BT /F1 ${fontSize} Tf ${line} Tm (${says}) Tj ET`;

  /** What draws this by way of so many others, each in the one before. */
  const inForms: Objects = {};
  for (let level = 0; level < levels; level++) {
    const isLast = level === levels - 1;
    const inside = isLast ? draws : `q 1 0 0 1 5 5 cm /X Do Q`;
    const moved = isLast && levels > 1 ? -5 * (levels - 1) : 0;
    inForms[form + level] = stream(
      `q ${1 / scale} 0 0 ${1 / scale} ${moved} ${moved} cm ${inside} Q`,
      `/Type /XObject /Subtype /Form /BBox [-900 -900 900 900] /Matrix [${scale} 0 0 ${scale} 0 0] /Resources << ${isLast ? resources : `/XObject << /X ${form + level + 1} 0 R >>`} >>
${place === 'mask' ? '/Group << /S /Transparency /CS /DeviceGray >>' : ''}`,
    );
  }
  const whole = '/BBox [0 0 300 300]';
  const [draw, has, page, more]: [draw: string, has: string, page: string, more: Objects] = {
    page: [draws, resources, '', {}],
    edge: [draws, resources, `/CropBox [0 ${150 + size * 0.2} 300 300]`, {}],
    form: ['/X Do', `/XObject << /X ${form} 0 R >>`, '', inForms],
    'form that was outside before': ['q 1 0 0 1 0 -900 cm /X Do Q /X Do', `/XObject << /X ${form} 0 R >>`, '', inForms],
    pattern: ['/Pattern cs /P scn 0 0 300 300 re f', `/Pattern << /P ${look} 0 R >>`, '', {
      [look]: stream(draws, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 ${whole} /XStep 300 /YStep 300 /Resources << ${resources} >>`),
    }],
    mask: ['/G gs 1 0 0 rg 0 0 300 300 re f', `/ExtGState << /G << /SMask << /Type /Mask /S /Alpha /G ${form} 0 R >> >> >>`, '', inForms],
    signature: ['', '', `/Annots [${lying} 0 R]`, {
      ...inForms,
      [lying]: `<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature${first}) /F 4 /Rect [0 0 300 300] /AP << /N ${look} 0 R >> >>`,
      [look]: stream('/X Do', `/Type /XObject /Subtype /Form ${whole} /Resources << /XObject << /X ${form} 0 R >> >>`),
    }],
    stamp: ['', '', `/Annots [${lying} 0 R]`, {
      [lying]: `<< /Type /Annot /Subtype /Stamp /Contents (Note ${first}) /F 4 /Rect [0 0 300 300] /AP << /N ${look} 0 R >> >>`,
      [look]: stream(draws, `/Type /XObject /Subtype /Form ${whole} /Resources << ${resources} >>`),
    }],
  }[place] as [string, string, string, Objects];
  return {
    [first]: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents ${contents} 0 R /Resources << ${has} >> ${page} >>`,
    [contents]: stream(`0.8 g 20 280 260 5 re f ${draw}`), ...fonts, ...more,
  };
}

promise('what somebody covers is searched for, however the page shows it, and found on a page that shows it in another way, where the button covers it so that nothing of it can be seen', {
  rounds: 60,
  make: (next) => ({ says: any(next, ['PETROVA', '8001014509', 'IVANOV', '0894381276']), covered: wayToShow(next), other: wayToShow(next) }),
  keep: async ({ says, covered, other }) => {
    const { bytes } = rawPdf('contract.pdf', { 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [100 0 R 200 0 R] /Count 2 >>', ...pageWith(says, covered, 100), ...pageWith(says, other, 200) });
    const red = (await redOn(bytes, 0))!;
    const { saved, again } = await download(bytes, [{ x: red.x - 1, y: red.y - 1, width: red.width + 2, height: red.height + 2 }]);
    // What is noted in a stamp is searched for as well.
    expect(saved.searched.map((text) => text.toUpperCase()).filter((text) => !text.startsWith('NOTE'))).toEqual([says]);
    expect(saved.leftovers).toMatchObject([{ pages: [1] }]);
    const made = await again();
    expect(made).toMatchObject({ leftovers: [], exposed: [], unread: [], unreadOn: [] });
    expect([await redOn(made.bytes, 0), await redOn(made.bytes, 1)]).toEqual([undefined, undefined]);
  },
});
