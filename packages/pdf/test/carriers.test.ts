import { PDFArray, PDFDocument, PDFName, PDFString, type PDFContext, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { beyondOf, carriersOf } from '../src/copy/carriers.ts';
import { at, holds, inverse, isEmpty, moved, overlap, SAME, times, type Box, type Matrix, type Point } from '../src/copy/geometry.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT] = [300, 400];
const WHOLE: Box = [0, 0, WIDTH, HEIGHT];
type Dict = Extract<NonNullable<Parameters<PDFContext['stream']>[1]>, Record<string, unknown>>;

/** The pages of a file that carry what is under a box on its first page. The file is saved and read again, as every file was. */
async function carriers(build: (doc: PDFDocument) => void, box = WHOLE): Promise<number[]> {
  const doc = await opened(build);
  return carriersOf(doc, new Map([[0, [box]]]), Array.from({ length: doc.getPageCount() - 1 }, (_, index) => index + 1));
}

async function opened(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const made = await PDFDocument.create();
  build(made);
  return PDFDocument.load(await made.save());
}

/** What is under boxes and lies beyond the edges of what a page shows, all of it in whole points. Pages are counted from zero. */
async function beyond(build: (doc: PDFDocument) => void, page: number, boxes: [page: number, box: Box][]): Promise<{ hidden: number[]; seen: number[] }[]> {
  const byPage = new Map(boxes.map(([index]) => [index, boxes.flatMap(([other, box]) => (other === index ? [box] : []))]));
  const found = beyondOf(await opened(build), byPage, [page]).get(page)!;
  return found.map(({ hidden, seen }) => ({ hidden: hidden.map(Math.round), seen: seen.map(Math.round) }));
}

/** A page with content written by hand, or with one that is there already. */
function draw(doc: PDFDocument, content: string | PDFRef[], resources: Dict = {}, more: Dict = {}): PDFPage {
  const page = doc.addPage([WIDTH, HEIGHT]);
  page.node.set(n('Contents'), typeof content === 'string' ? doc.context.register(doc.context.flateStream(content)) : doc.context.obj(content));
  page.node.set(n('Resources'), doc.context.obj(resources));
  for (const [key, value] of doc.context.obj(more).entries()) page.node.set(key, value);
  return page;
}
const stream = (doc: PDFDocument, content: string, entries: Dict = {}) => doc.context.register(doc.context.stream(content, entries));
const form = (doc: PDFDocument, content: string, resources: Dict = {}, more: Dict = {}) =>
  stream(doc, content, { Type: 'XObject', Subtype: 'Form', BBox: WHOLE, Resources: resources, ...more });
/** A picture in shades of gray, by the first of them. Another one is another picture. */
const picture = (doc: PDFDocument, first = 0, [Width, Height] = [10, 30], more: Dict = {}) =>
  doc.context.register(doc.context.flateStream(Uint8Array.from({ length: Width! * Height! }, (_, index) => (first + index) % 251), {
    Type: 'XObject', Subtype: 'Image', Width: Width!, Height: Height!, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...more,
  }));
/** One of the three parts of a picture that is as high as three pages. */
const part = (index: number, name = 'Im') => `q ${WIDTH} 0 0 ${3 * HEIGHT} 0 ${-HEIGHT * (2 - index)} cm /${name} Do Q`;
/** A box at the foot of one of them. There and a point around it, but on the page after that. */
const [FOOT, ABOVE]: [Box, Box] = [[50, 0, 150, 20], [49, 399, 151, 421]];
const text = (words: string, x = 20, y = 200) => `BT /F1 10 Tf ${x} ${y} Td (${words}) Tj ET`;
const Font = { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' } };

describe('a page carries what is under a box on another one', () => {
  test('if each of them shows its part of one tall picture', async () => {
    // As a web page is saved by a script on it: one picture of all that it shows, moved up a little more on every page.
    expect(await carriers((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1, 2]) draw(doc, part(index), { XObject: { Im } });
    })).toEqual([1, 2]);
  });

  test('if all that both draw is the same, but each shows another half of it', async () => {
    // As a program cuts a double page in two.
    expect(await carriers((doc) => {
      const spread = stream(doc, `${text('Maria Petrova')} ${text('Price list', 170)}`);
      for (const left of [0, 150]) draw(doc, [spread], { Font }, { CropBox: [left, 0, left + 150, HEIGHT] });
    })).toEqual([1]);
  });

  test('if the picture was saved for each of them', async () => {
    const saved = (first: number) => carriers((doc) => {
      for (const index of [0, 1]) draw(doc, part(index), { XObject: { Im: picture(doc, index * first) } });
    });
    expect(await saved(0)).toEqual([1]);
    // Another one of the same size is another scan or photo, and nothing is hidden in that.
    expect(await saved(1)).toEqual([]);
  });

  test('if they share only what is see-through in their pictures', async () => {
    // The shapes of letters are often kept like that, and the picture itself is one colour.
    expect(await carriers((doc) => {
      const SMask = picture(doc);
      for (const index of [0, 1]) draw(doc, part(index), { XObject: { Im: picture(doc, 1 + index, [1, 1], { SMask }) } });
    })).toEqual([1]);
  });

  test('if one draws the picture on the page and the other in a drawing', async () => {
    const mixed = (index: number) => carriers((doc) => {
      const XObject = { Im: picture(doc) };
      draw(doc, part(0), { XObject });
      draw(doc, '/A Do', { XObject: { A: form(doc, part(index), { XObject }) } });
      draw(doc, part(index), { XObject });
    });
    expect(await mixed(1)).toEqual([1, 2]);
    expect(await mixed(0)).toEqual([]);
  });

  test('if what draws it stands right behind another word', async () => {
    // Some programs save the space there.
    expect(await carriers((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1]) draw(doc, part(index).replace(' cm /Im Do Q', 'cm/Im DoQ'), { XObject: { Im } });
    })).toEqual([1]);
    expect(await carriers((doc) => {
      const spread = stream(doc, text('Maria Petrova').replace('Tj ET', 'TjET'));
      for (const left of [0, 150]) draw(doc, [spread], { Font }, { CropBox: [left, 0, left + 150, HEIGHT] });
    })).toEqual([1]);
  });

  test('if the page with the box spells the name of the picture in another way', async () => {
    // Any letter of a name may be written as its number.
    expect(await carriers((doc) => {
      const Im = picture(doc);
      for (const [index, spelled] of ['#49#6d', 'Im'].entries()) draw(doc, part(index, spelled), { XObject: { Im } });
    })).toEqual([1]);
  });

  /** Everything that a picture may be drawn in. */
  const DEEP: [where: string, draw: (doc: PDFDocument, index: number, XObject: Dict) => void][] = [
    ['in a drawing', (doc, index, XObject) => draw(doc, '/A Do', { XObject: { A: form(doc, part(index), { XObject }) } })],
    ['in a drawing in a drawing, moved in it', (doc, index, XObject) => {
      const inner = form(doc, part(2), { XObject }, { BBox: [0, 0, WIDTH, 3 * HEIGHT], Matrix: [1, 0, 0, 1, 0, -HEIGHT * (2 - index)] });
      draw(doc, '/A Do', { XObject: { A: form(doc, '/B Do', { XObject: { B: inner } }) } });
    }],
    ['in a drawing that has no list of its own', (doc, index, XObject) => {
      const bare = stream(doc, part(index), { Type: 'XObject', Subtype: 'Form', BBox: WHOLE });
      draw(doc, '/A Do', { XObject: { ...XObject, A: bare } });
    }],
    ['in a pattern', (doc, index, XObject) => {
      const tile = stream(doc, part(index), { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: WHOLE, XStep: WIDTH, YStep: HEIGHT, Resources: { XObject } });
      draw(doc, '/Pattern cs /P scn 0 0 300 400 re f', { Pattern: { P: tile } });
    }],
    ['in a mask', (doc, index, XObject) => {
      const G = form(doc, part(index), { XObject }, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      draw(doc, '/M gs 0 0 300 400 re f', { ExtGState: { M: { SMask: { S: 'Luminosity', G } } } });
    }],
    ['in the look of a note', (doc, index, XObject) => {
      const look = doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: WHOLE, AP: { N: form(doc, part(index), { XObject }) } });
      draw(doc, '').node.addAnnot(doc.context.register(look));
    }],
  ];
  test.each(DEEP)('if the picture is %s', async (_, drawn) => {
    expect(await carriers((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1]) drawn(doc, index, { Im });
    })).toEqual([1]);
    // But not a page that shows the same part of it.
    expect(await carriers((doc) => {
      const Im = picture(doc);
      for (const index of [1, 1]) drawn(doc, index, { Im });
    })).toEqual([]);
  });

  test.each(DEEP)('right beyond its edge, if the picture is %s', async (where, drawn) => {
    // A pattern may show the same in another place again, so all of its cell counts as being under the box.
    expect(await beyond((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1]) drawn(doc, index, { Im });
    }, 1, [[0, FOOT]])).toEqual([{ hidden: where === 'in a pattern' ? [-1, 399, 301, 801] : ABOVE, seen: WHOLE }]);
  });

  test('if they cut something down to other parts of it', async () => {
    // Two details of one plan. It has words and lines of its own.
    const details = (first: string, second: string) => carriers((doc) => {
      const Plan = form(doc, `${text('Maria Petrova')} 0 0 m 300 400 l S`, { Font });
      for (const cut of [first, second]) draw(doc, `q ${cut} n /Plan Do Q`, { XObject: { Plan } });
    });
    expect(await details('0 100 300 200 re W', '0 0 300 100 re W')).toEqual([1]);
    expect(await details('0 100 300 200 re W', '0 100 m 300 100 l 300 300 l 0 300 l h W*')).toEqual([]);
    // Of a round one there is no telling what is in it, but whether it is the same.
    const round = (x: number) => `${x} 200 m ${x} 300 ${x + 200} 300 ${x + 200} 200 c ${x} 100 l h W`;
    expect(await details(round(50), round(50))).toEqual([]);
    expect(await details(round(50), round(60))).toEqual([1]);
    expect(await details('0 100 300 200 re W', round(50))).toEqual([1]);
    expect(await details(round(50), '0 100 300 200 re W')).toEqual([]);
    // And with nothing but a W, a page shows nothing at all.
    expect(await details('', 'W')).toEqual([1]);
  });

  test('if it shows it so small that nobody would see it there', async () => {
    const shown = (scale: number) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, 'q 200 0 0 200 50 100 cm /Im Do Q', { XObject: { Im } });
      draw(doc, `q ${200 * scale} 0 0 ${200 * scale} 20 20 cm /Im Do Q`, { XObject: { Im } });
    });
    expect(await shown(0.1)).toEqual([1]);
    expect(await shown(0)).toEqual([1]);
    expect(await shown(0.8)).toEqual([]);
  });

  test('if something hides it there', async () => {
    const hidden = (before: string, after = '') => carriers((doc) => {
      const Im = picture(doc);
      const mask = form(doc, '1 g 0 0 9 9 re f', {}, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      const resources = {
        Font, XObject: { Im }, ExtGState: { Clear: { ca: 0 }, Full: { ca: 1 }, Masked: { SMask: { S: 'Luminosity', G: mask } }, Bare: { SMask: 'None' } },
        Properties: { Layer: doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Draft') })) },
      };
      for (const around of [['', ''], [before, after]]) draw(doc, `${around[0]} ${part(1)} ${around[1]}`, resources);
    });
    expect(await hidden('/OC /Layer BDC', 'EMC')).toEqual([1]);
    expect(await hidden('/OC /Layer BDC EMC')).toEqual([]);
    expect(await hidden('/P << /MCID 0 >> BDC', 'EMC')).toEqual([]);
    expect(await hidden('/Clear gs')).toEqual([1]);
    expect(await hidden('/Clear gs /Full gs')).toEqual([]);
    expect(await hidden('/Masked gs')).toEqual([1]);
    expect(await hidden('/Masked gs /Bare gs')).toEqual([]);
    expect(await hidden('q /Masked gs Q')).toEqual([]);
    // Letters that everything after them is cut to.
    expect(await hidden(`7 Tr ${text('A')}`)).toEqual([1]);
    expect(await hidden(`q 7 Tr ${text('A')} Q`)).toEqual([]);
  });

  test('if a note there is hidden', async () => {
    const stamped = (F: number) => carriers((doc) => {
      const look = form(doc, text('Maria Petrova'), { Font });
      for (const flags of [4, F]) {
        const note = doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 50, 250, 250], F: flags, AP: { N: look } });
        draw(doc, '').node.addAnnot(doc.context.register(note));
      }
    });
    expect(await stamped(4)).toEqual([]);
    expect(await stamped(2)).toEqual([1]);
  });

  test('if the look of a field there asks for it in the list of the form', async () => {
    expect(await carriers((doc) => {
      const Im = picture(doc);
      draw(doc, part(0), { XObject: { Im } });
      const look = stream(doc, part(1), { Type: 'XObject', Subtype: 'Form', BBox: WHOLE });
      const field = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: WHOLE, FT: 'Tx', T: PDFString.of('name'), AP: { N: look } }));
      draw(doc, '').node.addAnnot(field);
      doc.catalog.set(n('AcroForm'), doc.context.obj({ Fields: [field], DR: { XObject: { Im } } }));
    })).toEqual([1]);
  });

  test('if it takes it along, and nobody can say whether it shows it', async () => {
    const both = (content: string) => carriers((doc) => {
      const Im = picture(doc);
      for (const one of [part(1), content]) draw(doc, one, { Font, XObject: { Im } });
    });
    // The copying goes by the names that are written on the page, wherever that is.
    expect(await both(text('/Im'))).toEqual([1]);
    expect(await both(text('Im'))).toEqual([]);
  });

  test('if the page with the box cannot be read, and it shows less than all of something', async () => {
    const unread = (width: number) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, [stream(doc, 'q', {}), stream(doc, part(1), { Filter: 'Unknown' })], { XObject: { Im } });
      draw(doc, `q ${width} 0 0 200 0 0 cm /Im Do Q`, { XObject: { Im } });
    });
    expect(await unread(250)).toEqual([]);
    expect(await unread(350)).toEqual([1]);
  });
});

describe('a page stays as it is', () => {
  /** A contract the way offices write them, with the same letterhead, watermark and paper on every page. */
  const contract = ({ onItsSide, hasPaper = true }: { onItsSide?: number; hasPaper?: boolean } = {}) => (doc: PDFDocument) => {
    const [start, end, Logo] = [stream(doc, 'q'), stream(doc, 'Q'), picture(doc)];
    const Head = form(doc, `${text('ACME Ltd, 1 Main Street', 100, 370)} 20 360 m 280 360 l S q 60 0 0 20 20 370 cm /Logo Do Q`, { Font, XObject: { Logo } });
    const Draft = form(doc, `${text('DRAFT')}`, { Font }, { BBox: [0, 190, 60, 215] });
    // It runs over the edges of the page, and so nobody ever sees all of it.
    const Paper = picture(doc, 7);
    for (let index = 0; index < 6; index++) {
      const own = `${hasPaper ? 'q 310 0 0 410 -5 -5 cm /Paper Do Q' : ''} /Head Do ${text(`Clause ${index + 1}`)} q 2 2 -2 2 494 -264 cm /Draft Do Q`;
      const page = draw(doc, [start, stream(doc, own), end], { Font, XObject: { Head, Draft, Paper } });
      if (index === onItsSide) page.setSize(HEIGHT, WIDTH);
    }
  };
  test('with the letterhead, the watermark and the paper that all pages have', async () => {
    const [clause, watermark, logo]: Box[] = [[15, 195, 80, 215], [100, 150, 200, 250], [15, 365, 90, 395]];
    for (const box of [clause, watermark, logo, WHOLE]) expect(await carriers(contract(), box)).toEqual([]);
    // A page that lies on its side has the letterhead too, but above its edge.
    for (const box of [clause, watermark]) expect(await carriers(contract({ onItsSide: 4 }), box)).toEqual([]);
    for (const box of [logo, WHOLE]) expect(await carriers(contract({ onItsSide: 4 }), box)).toEqual([4]);
  });

  test('with the letterhead, also if the page with the box cannot be read', async () => {
    expect(await carriers((doc) => {
      contract({ hasPaper: false })(doc);
      doc.getPage(0).node.lookup(n('Contents'), PDFArray).push(stream(doc, '', { Filter: 'Unknown' }));
    })).toEqual([]);
  });

  test('if it shows all that is under the box as well, at another place', async () => {
    const shown = (box: Box) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, part(1), { XObject: { Im } });
      // The lower half of what the first page shows, and more below it.
      draw(doc, `q ${WIDTH} 0 0 ${3 * HEIGHT} 0 ${-HEIGHT / 2} cm /Im Do Q`, { XObject: { Im } });
    }, box);
    expect(await shown([50, 50, 250, 150])).toEqual([]);
    expect(await shown([50, 50, 250, 250])).toEqual([1]);
    expect(await shown([50, 250, 250, 300])).toEqual([1]);
  });

  test('if the box is over something else', async () => {
    const parts = (doc: PDFDocument) => {
      const Im = picture(doc);
      for (const index of [0, 1]) draw(doc, `q 0 0 300 200 re W n ${part(index)} Q ${text('Maria Petrova', 20, 300)}`, { Font, XObject: { Im } });
    };
    expect(await carriers(parts, [15, 295, 100, 315])).toEqual([]);
    expect(await carriers(parts, [15, 95, 100, 115])).toEqual([1]);
  });

  test('if the pictures of other pages are only in the list that it shares with them', async () => {
    expect(await carriers((doc) => {
      const resources = { XObject: { Im0: picture(doc), Im1: picture(doc, 1), Im2: picture(doc, 2) } };
      for (const index of [0, 1, 2]) draw(doc, part(1, `Im${index}`), resources);
    })).toEqual([]);
  });

  test('if it has the same box to tick, and that is not ticked there', async () => {
    const ticked = (...states: string[]) => carriers((doc) => {
      // The list with the pictures of all pages makes sure that this page is looked at more closely.
      const resources = { XObject: { Im0: picture(doc), Im1: picture(doc, 1) } };
      const N = { Yes: form(doc, '0 0 10 10 re f'), Off: form(doc, '0 0 10 10 re S') };
      for (const [index, AS] of states.entries()) {
        const box = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Btn', Rect: [50, 50, 60, 60], AS, AP: { N } });
        draw(doc, part(1, `Im${index}`), resources).node.addAnnot(doc.context.register(box));
      }
    });
    expect(await ticked('Yes', 'Off')).toEqual([]);
    expect(await ticked('Yes', 'Yes')).toEqual([]);
  });

  test('whatever is wrong with the page that has the box', async () => {
    for (const odd of [{ Annots: 5 }, { Annots: [5] }, { Contents: 5 }, { Resources: 5 }, { MediaBox: 5 }, { CropBox: [1, 1, 1, 1] }]) {
      expect(await carriers((doc) => {
        draw(doc, text('Maria Petrova'), { Font }, odd);
        draw(doc, text('Price list'), { Font });
      })).toEqual([]);
    }
  });

  test('if it is the same page once more', async () => {
    expect(await carriers((doc) => {
      const page = draw(doc, text('Maria Petrova'), { Font });
      doc.catalog.Pages().Kids().push(page.ref);
      doc.catalog.Pages().set(n('Count'), doc.context.obj(2));
    })).toEqual([]);
  });

  test('with the background of a web page, one small picture again and again', async () => {
    const tiled = (area: string) => carriers((doc) => {
      const Im = picture(doc);
      for (const move of [0, 13]) {
        const tile = stream(doc, 'q 40 0 0 40 0 0 cm /Im Do Q', {
          Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 40, 40], XStep: 40, YStep: 40, Matrix: [1, 0, 0, 1, move, move], Resources: { XObject: { Im } },
        });
        draw(doc, `/Pattern cs /P scn ${move ? area : '0 0 300 400 re'} f`, { Pattern: { P: tile } });
      }
    });
    expect(await tiled('0 0 300 400 re')).toEqual([]);
    // But one that shows only a corner of it, or corners of four.
    expect(await tiled('20 20 10 10 re')).toEqual([1]);
    expect(await tiled('40 40 30 30 re')).toEqual([1]);
  });

  test('without being read, if it has nothing that the page with the box draws', async () => {
    const doc = await PDFDocument.create();
    const Logo = picture(doc);
    draw(doc, text('Maria Petrova'), { Font, XObject: { Logo } });
    // A letterhead that is not on the page with the box says nothing about it either.
    const others = Array.from({ length: 3000 }, (_, index) => draw(doc, `${text(`Clause ${index}`)} ${part(1, 'Logo')}`, { Font, XObject: { Logo } }));
    let reads = 0;
    for (const { node } of others) {
      const content = node.Contents() as unknown as { contents: Uint8Array };
      const { contents } = content;
      Object.defineProperty(content, 'contents', { get: () => (reads++, contents) });
    }
    expect(carriersOf(doc, new Map([[0, [WHOLE]]]), others.map((_, index) => index + 1))).toEqual([]);
    // Only how long each of them is.
    expect(reads).toBeLessThanOrEqual(2 * others.length);
  });
});

describe('what is under a box lies beyond the edge of what a page shows', () => {
  const tall = (doc: PDFDocument) => {
    const Im = picture(doc);
    for (const index of [0, 1, 2]) draw(doc, part(index), { XObject: { Im } });
  };
  test('on the other pages of one tall picture, and not on the one with the box', async () => {
    expect(await beyond(tall, 1, [[0, FOOT]])).toEqual([{ hidden: ABOVE, seen: WHOLE }]);
    expect(await beyond(tall, 0, [[1, [50, 380, 150, 400]]])).toEqual([{ hidden: [49, -21, 151, 1], seen: WHOLE }]);
    expect(await beyond(tall, 2, [[0, FOOT]])).toEqual([{ hidden: [49, 799, 151, 821], seen: WHOLE }]);
    expect(await beyond(tall, 0, [[0, FOOT]])).toEqual([]);
    // With a box of its own as well, a page still has the others beside it.
    expect(await beyond(tall, 1, [[0, FOOT], [1, [20, 100, 90, 120]], [2, [50, 390, 60, 400]]])).toEqual([
      { hidden: ABOVE, seen: WHOLE }, { hidden: [49, -11, 61, 1], seen: WHOLE },
    ]);
  });

  test('at the side of a double page that was cut in two', async () => {
    expect(await beyond((doc) => {
      const spread = stream(doc, `${text('Maria Petrova')} ${text('Price list', 170)}`);
      for (const left of [0, 150]) draw(doc, [spread], { Font }, { CropBox: [left, 0, left + 150, HEIGHT] });
    }, 1, [[0, [130, 100, 150, 200]]])).toEqual([{ hidden: [129, 99, 151, 201], seen: [150, 0, 300, 400] }]);
  });

  test('at the edge that something is cut to, also in the middle of the page', async () => {
    // As Chrome prints a long page: with white around it, and nothing of the picture there.
    expect(await beyond((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1]) draw(doc, `q 20 30 260 340 re W n q 300 0 0 1200 0 ${340 * index - 800} cm /Im Do Q Q`, { XObject: { Im } });
    }, 1, [[0, [50, 10, 150, 50]]])).toEqual([{ hidden: [49, 369, 151, 391], seen: [20, 30, 280, 370] }]);
  });

  test('with only a point of it to be seen, but not what the page shows of it besides', async () => {
    // Each page begins with the last points of the one before.
    const repeated = (points: number, box: Box) => beyond((doc) => {
      const Im = picture(doc);
      for (const index of [0, 1]) draw(doc, `q 300 0 0 1200 0 ${(400 - points) * index - 800} cm /Im Do Q`, { XObject: { Im } });
    }, 1, [[0, box]]);
    expect(await repeated(0.8, FOOT)).toEqual([{ hidden: [49, 399, 151, 420], seen: WHOLE }]);
    expect(await repeated(30, [50, 0, 150, 80])).toEqual([{ hidden: [49, 399, 151, 451], seen: WHOLE }]);
    expect(await repeated(30, FOOT)).toEqual([]);
  });

  test('unless it can be seen at another place on the page', async () => {
    const shown = (...draws: string[]) => beyond((doc) => {
      const Im = picture(doc);
      const mask = form(doc, '1 g 0 0 9 9 re f', {}, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      for (const one of [part(0), draws.join(' ')]) draw(doc, one, { XObject: { Im }, ExtGState: { Masked: { SMask: { S: 'Luminosity', G: mask } } } });
    }, 1, [[0, FOOT]]);
    // The next part of the picture on the left, and on the right the one that is under the box.
    const next = `q 0 0 150 400 re W n ${part(1)} Q`;
    const [hidden, seen] = [ABOVE, [0, 0, 150, 400]];
    expect(await shown(next)).toEqual([{ hidden, seen }]);
    expect(await shown(next, 'q 160 0 140 400 re W n 1 0 0 1 120 0 cm', part(0), 'Q')).toEqual([]);
    // But not if it is half as large, or if nobody can say what a mask leaves of it.
    expect(await shown(next, 'q .4 0 0 .4 180 0 cm', part(0), 'Q')).toContainEqual({ hidden, seen });
    expect(await shown(next, 'q /Masked gs 160 0 140 400 re W n 1 0 0 1 120 0 cm', part(0), 'Q')).toContainEqual({ hidden, seen });
    // Many programs draw a picture strip by strip. Where one ends and the next begins there is no edge.
    const strips = Array.from({ length: 34 }, (_, index) => `q 0 ${index * 12} 300 ${11.995} re W n ${part(0)} Q`);
    expect(await shown(...strips)).toEqual([]);
  });

  test('beside another part of the same picture on the page with the box', async () => {
    // Two columns, the second goes on where the first ends.
    const columns = [0, 1].map((index) => `q ${160 * index} 0 140 400 re W n q 140 0 0 1200 ${160 * index} ${400 * index - 800} cm /Im Do Q Q`).join(' ');
    expect(await beyond((doc) => draw(doc, columns, { XObject: { Im: picture(doc) } }), 0, [[0, [20, 0, 80, 20]]])).toEqual([
      { hidden: [179, 399, 241, 421], seen: [160, 0, 300, 400] },
    ]);
  });

  test('once at each place where a page draws it, however often it is under the box', async () => {
    // A sign on a map, and each page shows the other half of it. Every one with every other would be a million.
    const signs = (half: number) => Array.from({ length: 1000 }, (_, index) => `q 1 0 0 1 ${(index % 40) * 7} ${Math.floor(index / 40) * 15} cm ${half * 3} 0 3 3 re W n /Sign Do Q`).join(' ');
    const found = await beyond((doc) => {
      const Sign = form(doc, '0 0 6 3 re f', {}, { BBox: [0, 0, 6, 3] });
      for (const half of [0, 1]) draw(doc, signs(half), { XObject: { Sign } });
    }, 1, [[0, WHOLE]]);
    expect(found).toHaveLength(1000);
    expect(found[41]).toEqual({ hidden: [6, 14, 11, 19], seen: [10, 15, 13, 18] });
  });

  test('wherever it may be, if a page cannot be read', async () => {
    const unread = (doc: PDFDocument, content: string) => [stream(doc, 'q', {}), stream(doc, content, { Filter: 'Unknown' })];
    // Nobody can say what of the picture is under the box: it may be all that the other page does not show.
    expect(await beyond((doc) => {
      const Im = picture(doc);
      draw(doc, unread(doc, part(1)), { XObject: { Im } });
      draw(doc, 'q 350 0 0 200 0 0 cm /Im Do Q', { XObject: { Im } });
    }, 1, [[0, FOOT]])).toEqual([{ hidden: [299, -1, 351, 201], seen: WHOLE }]);

    const around = await beyond((doc) => {
      const Im = picture(doc);
      draw(doc, part(0), { XObject: { Im } });
      draw(doc, unread(doc, part(1)), { XObject: { Im } });
    }, 1, [[0, FOOT], [1, FOOT]]);
    const isHidden = (place: Point) => around.some(({ hidden }) => holds(hidden as Box, place));
    expect(([[-0.5, 200], [300.5, 200], [150, -0.5], [150, 400.5], [150, 200]] as Point[]).map(isHidden)).toEqual([true, true, true, true, false]);
    // One that has nothing of it has nothing beyond its edges either.
    expect(await beyond((doc) => {
      draw(doc, part(0), { XObject: { Im: picture(doc) } });
      draw(doc, unread(doc, part(1)), {});
    }, 1, [[0, FOOT]])).toEqual([]);
  });
});

/**
 * Pages made at random, that show the same picture in every way there is: moved, turned by quarters, mirrored, stretched, cut
 * and cut again, in the content of the page and in drawings. Whether some place of the picture can be seen on a page is asked
 * here in the plainest way: by going from step to step, from the picture to the page.
 */
test('of pages made at random, all those are named that do not show what is under the box, and no others, and where it lies beside what they show', async () => {
  let seed = 1;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const between = (from: number, to: number) => from + next() * (to - from);
  interface Step { matrix: Matrix; cut: Box; isDrawing: boolean }
  const UNCUT: Box = [-9999, -9999, 9999, 9999];

  const step = (): Step => {
    const [across, up] = [between(0.7, 1.4), between(0.7, 1.4)].map((scale) => (next() < 0.2 ? -scale : scale)) as [number, number];
    // What is turned or mirrored comes back to where the page is.
    const matrix = times(next() < 0.2 ? [0, up, across, 0, 0, 0] : [across, 0, 0, up, 0, 0], [1, 0, 0, 1, between(-80, 80), between(-80, 80)]);
    const [left, bottom] = moved(WHOLE, matrix);
    const [x, y] = [between(-100, 150), between(-100, 200)];
    return {
      matrix: times(matrix, [1, 0, 0, 1, Math.min(0, -left), Math.min(0, -bottom)]), isDrawing: next() < 0.5,
      cut: next() < 0.5 ? [x, y, x + between(50, 400), y + between(50, 500)] : UNCUT,
    };
  };
  const steps = (): Step[] => {
    const [width, height] = [between(100, 900), between(100, 900)];
    const size: Matrix = [width, 0, 0, height, between(-width / 2, WIDTH / 2), between(-height / 2, HEIGHT / 2)];
    return [...Array.from({ length: next() * 4 }, step), { matrix: size, cut: [0, 0, 1, 1], isDrawing: false }];
  };
  const written = (doc: PDFDocument, Im: PDFRef, all: Step[]) => all.reduceRight<[content: string, resources: Dict]>(([content, resources], { matrix, cut, isDrawing }) => {
    if (isDrawing) return ['/X Do', { XObject: { X: form(doc, content, resources, { Matrix: matrix, BBox: cut }) } }];
    const [left, bottom, right, top] = cut;
    return [`q ${matrix.join(' ')} cm ${left} ${bottom} ${right - left} ${top - bottom} re W n ${content} Q`, resources];
  }, ['/Im Do', { XObject: { Im } }]);
  const canBeSeen = (all: Step[], place: Point): boolean => {
    let now = place;
    for (const { matrix, cut } of all.toReversed()) {
      if (!holds(cut, now)) return false;
      now = at(now, matrix);
    }
    return holds(WHOLE, now);
  };

  const made = await PDFDocument.create();
  const Im = picture(made);
  const all = Array.from({ length: 60 }, steps);
  for (const own of all) draw(made, ...written(made, Im, own));
  const doc = await PDFDocument.load(await made.save());
  /** From the picture to each page, and where on the page it can be seen. */
  const [wholes, shown]: [Matrix[], Box[]] = [[], []];
  for (const own of all) {
    let [whole, box] = [SAME, WHOLE];
    for (const { matrix, cut } of own) {
      whole = times(matrix, whole);
      box = overlap(box, moved(cut, whole));
    }
    wholes.push(whole);
    shown.push(box);
  }
  const sizeOf = ([a, b, c, d]: Matrix) => Math.sqrt(Math.abs(a * d - b * c));

  let [stayed, became, beside] = [0, 0, 0];
  for (const index of all.keys()) {
    const [x, y] = [between(0, 250), between(0, 350)];
    const box: Box = [x, y, x + between(5, 200), y + between(5, 200)];
    const others = Array.from(all.keys()).filter((other) => other !== index);
    const found = carriersOf(doc, new Map([[index, [box]]]), others);

    // Places all over what is under the box, but not in a narrow edge.
    const [left, bottom, right, top] = overlap(shown[index]!, box);
    const [across, up] = [right - left, top - bottom].map((size) => size - 2 * Math.min(1, size / 4)) as [number, number];
    const places = across > 0 && up > 0 ? Array.from({ length: 21 * 21 }, (_, count): Point => [(left + right) / 2 + ((count % 21) / 20 - 0.5) * across, (bottom + top) / 2 + (Math.floor(count / 21) / 20 - 0.5) * up]) : [];
    const inPicture = places.map((place) => at(place, inverse(wholes[index]!)!));
    expect(inPicture.every((place) => canBeSeen(all[index]!, place))).toBe(true);
    const expected = others.filter((other) => places.length > 0 && (sizeOf(wholes[other]!) < sizeOf(wholes[index]!) / 2 || !inPicture.every((place) => canBeSeen(all[other]!, place))));
    expect([index, ...found]).toEqual([index, ...expected]);
    became += found.length;
    stayed += others.length - found.length;

    // Where nothing of the picture can be seen, it has no edge either.
    const some = others.filter((other) => other % 10 === index % 10 && !isEmpty(shown[other]!));
    for (const [other, edges] of beyondOf(doc, new Map([[index, [box]]]), some)) {
      const [left, bottom, right, top] = shown[other]!;
      for (const place of inPicture) {
        const [x, y] = at(place, wholes[other]!);
        /** How far inside the edge of what can be seen it is. */
        const inside = Math.min(x - left, right - x, y - bottom, top - y);
        const isBeyond = edges.some(({ hidden }) => holds(hidden, [x, y]));
        // A little beyond the edge it may be there only because numbers are rounded, and up to a point inside it nobody would see it.
        if (inside < -0.1 && !isBeyond || inside > 1 && isBeyond) expect.fail(`${place} of ${index} on ${other}, ${inside} inside: ${JSON.stringify(edges)}`);
        if (isBeyond) beside++;
      }
    }
  }
  expect(Math.min(stayed, became, beside)).toBeGreaterThan(1000);
});
