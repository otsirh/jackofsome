import {
  decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, PDFStream, PDFString, type PDFContext, type PDFPage, type PDFRef,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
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

  test('if the picture was saved for each of them, and is what is see-through in itself', async () => {
    expect(await carriers((doc) => {
      for (const index of [0, 1]) {
        const Im = picture(doc);
        doc.context.lookup(Im, PDFStream).dict.set(n('SMask'), Im);
        draw(doc, part(index), { XObject: { Im } });
      }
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

  test.each(DEEP)('if the picture is %s, and a short name says how all of that is packed', async (_, drawn) => {
    // pdf.js goes by that name too. Without it nobody can tell what is drawn there.
    const shown = (first: number) => carriers((doc) => {
      const Im = picture(doc);
      for (const index of [first, 1]) drawn(doc, index, { Im });
      for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
        if (!(object instanceof PDFRawStream) || ref === Im) continue;
        const plain = decodePDFRawStream(object).decode();
        object.dict.delete(n('Filter'));
        object.dict.set(n('F'), n('FlateDecode'));
        object.updateContents(deflateSync(plain));
      }
    });
    expect(await shown(0)).toEqual([1]);
    expect(await shown(1)).toEqual([]);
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

  /** The same with something on top of it on the fourth page. */
  const contractWith = (cover: string, how: Parameters<typeof contract>[0] = {}) => (doc: PDFDocument) => {
    contract(how)(doc);
    const { node } = doc.getPage(3);
    node.set(n('Contents'), doc.context.obj([...node.lookup(n('Contents'), PDFArray).asArray(), stream(doc, cover)]));
  };
  test('with a letterhead as large as the page, whatever lies on top of it where it has nothing', async () => {
    const [clause, line, address, logo]: Box[] = [[15, 195, 80, 215], [100, 355, 200, 365], [95, 366, 250, 385], [15, 365, 90, 395]];
    const [photo, cell] = ['0 0 300 300 re f', '.9 g 0 340 300 15 re f'];
    for (const box of [clause, line, address, logo]) {
      expect(await carriers(contractWith(photo, { hasPaper: false }), box)).toEqual([]);
      expect(await carriers(contractWith(cell, { hasPaper: false }), box)).toEqual([]);
    }
    // But not if it lies on a line of it, on its words or on its logo.
    expect(await carriers(contractWith('150 350 20 20 re f', { hasPaper: false }), line)).toEqual([3]);
    expect(await carriers(contractWith('150 350 20 20 re f', { hasPaper: false }), logo)).toEqual([]);
    expect(await carriers(contractWith('180 368 20 10 re f', { hasPaper: false }), address)).toEqual([3]);
    expect(await carriers(contractWith('30 375 20 10 re f', { hasPaper: false }), logo)).toEqual([3]);
    expect(await carriers((doc) => {
      const Head = form(doc, 'q 60 0 0 20 20 370 cm /Logo Do Q 20 100 m 280 100 l S', { XObject: { Logo: picture(doc) } });
      for (const cover of ['', '30 375 20 10 re f', '30 200 20 10 re f']) draw(doc, `/Head Do ${cover}`, { XObject: { Head } });
    }, logo)).toEqual([1]);
    // Paper has something everywhere.
    expect(await carriers(contractWith(photo), clause)).toEqual([3]);
    expect(await carriers(contractWith(photo), logo)).toEqual([]);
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

describe('a page carries what is under a box on another one, if there is something on top of it', () => {
  /** One picture as high as three pages without their margins. It moves up from page to page, and each paints its margins over it. */
  const [MARGIN, INNER] = [30, HEIGHT - 60];
  const between = (index: number, margins = `1 g 0 0 300 ${MARGIN} re f 0 ${HEIGHT - MARGIN} 300 ${MARGIN} re f`) =>
    `q 240 0 0 ${3 * INNER} 30 ${HEIGHT - MARGIN - (3 - index) * INNER} cm /Im Do Q ${margins}`;
  const [LAST, BELOW]: [Box, Box] = [[60, 35, 200, 50], [60, 5, 200, 25]];

  test('as the white margin of the next page of one tall picture', async () => {
    // As jsPDF saves what html2canvas has made of a web page. The last lines of a page are drawn once more at the top of the next one.
    const pages = (doc: PDFDocument) => {
      const Im = picture(doc);
      for (const index of [0, 1, 2]) draw(doc, between(index), { XObject: { Im } });
    };
    expect(await carriers(pages, LAST)).toEqual([1, 2]);
    // What the first page hides under its own margin is what the next one begins with.
    expect(await carriers(pages, BELOW)).toEqual([2]);
    expect(await carriers(pages, [60, 5, 200, 50])).toEqual([1, 2]);
    // Its first pixels are mixed with the ones under the margin.
    expect(await beyond(pages, 1, [[0, LAST]])).toEqual([{ hidden: [59, 374, 201, 391], seen: [0, 0, 300, 370] }]);
    expect(await beyond(pages, 0, [[1, [60, 355, 200, 370]]])).toEqual([{ hidden: [59, 14, 201, 31], seen: [0, 30, 300, 400] }]);
    expect(await beyond(pages, 1, [[0, BELOW]])).toEqual([]);
  });

  /** A letterhead, and a box over a part of it. */
  const HEAD = 'q 200 0 0 60 50 300 cm /Im Do Q';
  const COVERED: Box = [60, 310, 120, 350];
  type Cover = [what: string, content: string, resources?: (doc: PDFDocument) => Dict];
  const Shading = (doc: PDFDocument) => doc.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 300, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [0.9], N: 1 } });
  /** All that a page may paint over it. Each of these takes up what is from 40 to 110 across and from 290 to 370 up. */
  const COVERS: Cover[] = [
    ['a white rectangle', '1 g 40 290 70 80 re f'],
    ['one that is drawn from corner to corner', '1 g 40 290 m 110 290 l 110 370 l 40 370 l h f'],
    ['one that is turned', 'q .7071 .7071 -.7071 .7071 75 295 cm 0 0 49.5 49.5 re f Q'],
    ['one that is cut out of a larger one', 'q 40 290 70 80 re W n 0 0 300 400 re f Q'],
    ['one of many in one path', '10 10 20 20 re 40 290 70 80 re 10 50 20 20 re f'],
    ['a round shape', '40 330 m 40 385 110 385 110 330 c 110 275 40 275 40 330 c f'],
    ['a shape of any kind', '40 290 m 75 300 l 110 290 l 110 370 l 75 360 l 40 370 l h f'],
    ['a thick line', '80 w 40 330 m 110 330 l S'],
    ['the lines around something, if they are thick', '30 w 55 305 40 50 re S'],
    ['a line that is thick for the measures it is drawn in', 'q 40 0 0 40 0 0 cm 2 w 1 8.25 m 2.75 8.25 l S Q'],
    ['strips side by side', Array.from({ length: 100 }, (_, index) => `40 ${290 + index * 0.8} 70 .8 re f`).join(' ')],
    ['lines side by side', Array.from({ length: 80 }, (_, index) => `40 ${290.5 + index} m 110 ${290.5 + index} l S`).join(' ')],
    ['a picture', 'q 70 0 0 80 40 290 cm /Photo Do Q', (doc) => ({ XObject: { Photo: picture(doc, 9) } })],
    ['a picture written among the commands', 'q 70 0 0 80 40 290 cm BI /W 1 /H 1 /CS /G /BPC 8 ID x EI Q'],
    ['a drawing', '/Panel Do', (doc) => ({ XObject: { Panel: form(doc, '1 g 40 290 70 80 re f') } })],
    ['a drawing in a drawing', '/Panel Do', (doc) => ({ XObject: { Panel: form(doc, '/Inner Do', { XObject: { Inner: form(doc, '1 g 40 290 70 80 re f') } }) } })],
    ['a drawing that is cut to its edges', '/Panel Do', (doc) => ({ XObject: { Panel: form(doc, '1 g 0 0 300 400 re f', {}, { BBox: [40, 290, 110, 370] }) } })],
    ['colours that run into one another', 'q 40 290 70 80 re W n /Fade sh Q', (doc) => ({ Shading: { Fade: Shading(doc) } })],
    ['a pattern', '/Pattern cs /Fade scn 40 290 70 80 re f', (doc) => ({ Pattern: { Fade: { Type: 'Pattern', PatternType: 2, Shading: Shading(doc) } } })],
    ['something that lets half of it through', '/Half gs 1 g 40 290 70 80 re f', () => ({ ExtGState: { Half: { ca: 0.5 } } })],
    ['something that is blended with it', '/Blend gs 0 g 40 290 70 80 re f', () => ({ ExtGState: { Blend: { BM: 'Multiply' } } })],
    ['something on a layer', '/OC /Layer BDC 1 g 40 290 70 80 re f EMC', (doc) => ({ Properties: { Layer: doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Cover') })) } })],
  ];
  /** The same letterhead on two pages, with something before and after it on each. */
  const head = (resources: Cover[2], ...pages: [before: string, after: string][]) => (doc: PDFDocument) => {
    const { XObject, ...others } = (resources?.(doc) ?? {}) as Record<string, Dict>;
    const all = { ...others, XObject: { ...XObject, Im: picture(doc) } };
    for (const [before, after] of pages) draw(doc, `q ${before} Q ${HEAD} q ${after} Q`, all);
  };
  test.each(COVERS)('as %s', async (_, cover, resources) => {
    expect(await carriers(head(resources, ['', ''], ['', cover]), COVERED)).toEqual([1]);
    // If only a corner of it is hidden, that may be the one with the name.
    expect(await carriers(head(resources, ['', ''], ['', `1 0 0 1 -30 -30 cm ${cover}`]), COVERED)).toEqual([1]);
    // What lies under it hides nothing, nor what lies beside it, and what is the same on both pages is a part of the letterhead.
    expect(await carriers(head(resources, ['', ''], [cover, '']), COVERED)).toEqual([]);
    expect(await carriers(head(resources, ['', ''], ['', `1 0 0 1 85 0 cm ${cover}`]), COVERED)).toEqual([]);
    expect(await carriers(head(resources, ['', cover], ['', cover]), COVERED)).toEqual([]);
    // But not if it lies there in another place.
    expect(await carriers(head(resources, ['', cover], ['', `1 0 0 1 -20 0 cm ${cover}`]), COVERED)).toEqual([1]);
    // The page with the box may hide it as well. It is under the box all the same, and must not be left on a page that hides it in another way.
    expect(await carriers(head(resources, ['', cover], ['', '1 g 45 295 170 80 re f']), COVERED)).toEqual([1]);
    expect(await carriers(head(resources, ['', cover], ['', '']), COVERED)).toEqual([]);
  });

  const SOLID = '1 g 40 290 70 80 re f';
  /** The same for something that is painted over the letterhead on the second page only. */
  const covered = (cover: string, resources?: Cover[2]) => carriers(head(resources, ['', ''], ['', cover]), COVERED);

  test('unless nobody can see that', async () => {
    const see = (cover: string, how: Dict) => covered(cover, () => ({ ExtGState: { How: how } }));
    expect(await see(`/How gs ${SOLID}`, { ca: 0 })).toEqual([]);
    expect(await see(`/How gs ${SOLID}`, { ca: 0.02 })).toEqual([]);
    expect(await see(`/How gs ${SOLID}`, { ca: 0.2 })).toEqual([1]);
    // How much a line hides is said in another place.
    expect(await see('/How gs 80 w 40 330 m 110 330 l S', { ca: 0 })).toEqual([1]);
    expect(await see('/How gs 80 w 40 330 m 110 330 l S', { CA: 0 })).toEqual([]);
    // Lines, words and what is around the place leave it in sight.
    expect(await covered('.5 w 0 325 m 300 325 l S 80 0 m 80 400 l S 0 335 300 1 re f')).toEqual([]);
    expect(await covered('1 w 20 280 200 100 re S 25 285 190 90 re S')).toEqual([]);
    expect(await covered(text('Clause 7 of the contract', 40, 330), () => ({ Font }))).toEqual([]);
    expect(await covered('1 g 0 0 300 400 re 50 300 200 60 re f*')).toEqual([]);
    expect(await covered('1 g 0 0 300 400 re 50 300 m 50 360 l 250 360 l 250 300 l h f')).toEqual([]);
    expect(await covered('1 g 0 0 300 400 re 50 300 200 60 re f')).toEqual([1]);
    // Nothing is painted by a path that only says where to cut.
    expect(await covered('40 290 70 80 re W n')).toEqual([]);
  });

  test('or if it is so pale there that nobody can see it', async () => {
    const pale = (...opacities: number[]) => carriers((doc) => {
      const Im = picture(doc);
      for (const ca of opacities) draw(doc, `/Pale gs ${HEAD}`, { XObject: { Im }, ExtGState: { Pale: { ca } } });
    }, COVERED);
    expect(await pale(1, 0.02, 0.3)).toEqual([1]);
    // A watermark is as pale on all pages.
    expect(await pale(0.02, 0.02, 1)).toEqual([]);
  });

  test('as a note, whether it says what it looks like or leaves that to the reader', async () => {
    const noted = (note: (doc: PDFDocument) => Dict, box = COVERED) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, HEAD, { XObject: { Im } });
      const page = draw(doc, HEAD, { XObject: { Im } });
      page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Rect: [40, 290, 110, 370], ...note(doc) })));
    }, box);
    const look = (doc: PDFDocument) => ({ AP: { N: form(doc, '1 g 0 0 10 10 re f', {}, { BBox: [0, 0, 10, 10] }) } });
    expect(await noted((doc) => ({ Subtype: 'Stamp', ...look(doc) }))).toEqual([1]);
    expect(await noted((doc) => ({ Subtype: 'Stamp', ...look(doc) }), [120, 310, 200, 350])).toEqual([]);
    expect(await noted((doc) => ({ Subtype: 'Stamp', AP: { N: form(doc, '.1 w 0 0 10 10 re S', {}, { BBox: [0, 0, 10, 10] }) } }))).toEqual([]);
    expect(await noted(() => ({ Subtype: 'Square', IC: [1, 1, 1] }))).toEqual([1]);
    expect(await noted(() => ({ Subtype: 'Widget', FT: 'Tx', MK: { BG: [1] } }))).toEqual([1]);
    // No color at all is written like this.
    expect(await noted(() => ({ Subtype: 'Widget', FT: 'Tx', MK: { BG: [] } }))).toEqual([]);
    // There is nothing to see of these.
    expect(await noted((doc) => ({ Subtype: 'Stamp', F: 2, ...look(doc) }))).toEqual([]);
    for (const Subtype of ['Link', 'Popup', 'Widget']) expect(await noted(() => ({ Subtype }))).toEqual([]);
  });

  test('as a note whose look does not say how large it is, or says that it is nothing', async () => {
    // pdf.js makes these neither larger nor smaller, and shows as much of them as there is room for in the note.
    const noted = (content: string, more: Dict) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, HEAD, { XObject: { Im } });
      const look = stream(doc, content, { Type: 'XObject', Subtype: 'Form', Resources: {}, ...more });
      const note = doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [40, 290, 110, 370], AP: { N: look } });
      draw(doc, HEAD, { XObject: { Im } }).node.addAnnot(doc.context.register(note));
    }, COVERED);
    for (const more of [{}, { BBox: [0, 0, 0, 0] }, { BBox: [0, 0, 70, 0] }, { BBox: [0, 0, 1, 1, 5] }] satisfies Dict[]) {
      expect(await noted('1 g 0 0 70 80 re f', more)).toEqual([1]);
      expect(await noted('1 g 0 0 1 1 re f', more)).toEqual([]);
    }
  });

  test('as a field that comes before it in the list of notes: pdf.js draws all fields last', async () => {
    const listed = (...notes: [Subtype: string, content: string][]) => carriers((doc) => {
      const XObject = { Im: picture(doc) };
      draw(doc, HEAD, { XObject });
      const page = draw(doc, '');
      for (const [Subtype, content] of notes) {
        page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype, Rect: WHOLE, AP: { N: form(doc, content, { XObject }) } })));
      }
    }, COVERED);
    expect(await listed(['Widget', SOLID], ['Stamp', HEAD])).toEqual([1]);
    expect(await listed(['Stamp', HEAD], ['Widget', SOLID])).toEqual([1]);
    expect(await listed(['Stamp', SOLID], ['Stamp', HEAD])).toEqual([]);
    expect(await listed(['Widget', HEAD], ['Stamp', SOLID])).toEqual([]);
  });

  test('unless the page shows it at another place as well', async () => {
    const again = (...more: string[]) => carriers(head(undefined, ['', ''], ['', [SOLID, ...more].join(' ')]), COVERED);
    expect(await again(`1 0 0 1 0 -200 cm ${HEAD}`)).toEqual([]);
    expect(await again(`1 0 0 1 0 -200 cm ${HEAD} ${SOLID}`)).toEqual([1]);
    expect(await again(HEAD)).toEqual([]);
    // Each of the two shows another half of it.
    expect(await again(`q 1 0 0 1 0 -200 cm ${HEAD} 1 g 40 290 50 80 re f Q 1 0 0 1 0 -100 cm ${HEAD} 1 g 90 290 50 80 re f`)).toEqual([1]);
  });

  test('wherever the two are drawn', async () => {
    const mixed = (build: (doc: PDFDocument, XObject: Dict) => void) => carriers((doc) => {
      const XObject = { Im: picture(doc) };
      draw(doc, HEAD, { XObject });
      build(doc, XObject);
    }, COVERED);
    // One of them in a drawing, or both, or in different parts of the content.
    expect(await mixed((doc, XObject) => draw(doc, `/A Do ${SOLID}`, { XObject: { A: form(doc, HEAD, { XObject }) } }))).toEqual([1]);
    expect(await mixed((doc, XObject) => draw(doc, '/A Do', { XObject: { A: form(doc, `${HEAD} ${SOLID}`, { XObject }) } }))).toEqual([1]);
    expect(await mixed((doc, XObject) => draw(doc, `${SOLID} /A Do`, { XObject: { A: form(doc, HEAD, { XObject }) } }))).toEqual([]);
    expect(await mixed((doc, XObject) => draw(doc, '/A Do', { XObject: { A: form(doc, `${SOLID} ${HEAD}`, { XObject }) } }))).toEqual([]);
    expect(await mixed((doc, XObject) => draw(doc, [stream(doc, HEAD), stream(doc, SOLID)], { XObject }))).toEqual([1]);
    expect(await mixed((doc, XObject) => draw(doc, [stream(doc, SOLID), stream(doc, HEAD)], { XObject }))).toEqual([]);
    // A drawing moves what is in it, and cuts it to its edges.
    const panel = (doc: PDFDocument, more: Dict) => ({ Panel: form(doc, '1 g 0 0 70 80 re f', {}, more) });
    expect(await mixed((doc, XObject) => draw(doc, `${HEAD} /Panel Do`, { XObject: { ...XObject, ...panel(doc, { Matrix: [1, 0, 0, 1, 40, 290] }) } }))).toEqual([1]);
    expect(await mixed((doc, XObject) => draw(doc, `${HEAD} /Panel Do`, { XObject: { ...XObject, ...panel(doc, { Matrix: [1, 0, 0, 1, 130, 290] }) } }))).toEqual([]);
    expect(await mixed((doc, XObject) => draw(doc, `${HEAD} 1 0 0 1 40 290 cm /Panel Do`, { XObject: { ...XObject, ...panel(doc, { BBox: [0, 0, 15, 80] }) } }))).toEqual([]);
    // Nobody knows what one paints that draws itself, but not beyond its edges.
    const endless = (BBox: Box) => mixed((doc, XObject) => {
      const Panel = doc.context.nextRef();
      doc.context.assign(Panel, doc.context.stream('/Panel Do', { Type: 'XObject', Subtype: 'Form', BBox, Resources: { XObject: { Panel } } }));
      draw(doc, `${HEAD} /Panel Do`, { XObject: { ...XObject, Panel } });
    });
    expect(await endless([40, 290, 110, 370])).toEqual([1]);
    expect(await endless([130, 290, 200, 370])).toEqual([]);
    // What is in a mask is under the mask, and what the mask hides is hidden on the other page only if that has the same one.
    expect(await mixed((doc, XObject) => {
      const G = form(doc, SOLID, {}, { Group: { S: 'Transparency', CS: 'DeviceGray' } });
      draw(doc, `${HEAD} q /M gs 0 0 0 0 re f Q`, { XObject, ExtGState: { M: { SMask: { S: 'Luminosity', G } } } });
    })).toEqual([]);
  });

  test('if it is a copy of the picture, or one that shows it in another size', async () => {
    const copied = (own: string, cover: string) => carriers((doc) => {
      for (const one of [HEAD, `${own} ${cover}`]) draw(doc, one, { XObject: { Im: picture(doc) } });
    }, COVERED);
    expect(await copied(HEAD, '')).toEqual([]);
    expect(await copied(HEAD, SOLID)).toEqual([1]);
    const larger = 'q 300 0 0 90 0 100 cm /Im Do Q';
    expect(await copied(larger, '')).toEqual([]);
    expect(await copied(larger, '1 g 90 150 20 20 re f')).toEqual([1]);
    expect(await copied(larger, '1 g 200 150 20 20 re f')).toEqual([]);
  });

  test('as something over a pattern, if no cell of it is left to be seen', async () => {
    const tiled = (cover: string) => carriers((doc) => {
      const P = stream(doc, 'q 40 0 0 40 0 0 cm /Im Do Q', {
        Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 40, 40], XStep: 40, YStep: 40, Resources: { XObject: { Im: picture(doc) } },
      });
      for (const one of ['', cover]) draw(doc, `/Pattern cs /P scn 0 0 300 400 re f ${one}`, { Pattern: { P } });
    });
    expect(await tiled('1 g 0 0 300 370 re f')).toEqual([1]);
    expect(await tiled('1 g 0 0 300 350 re f')).toEqual([]);
    expect(await tiled('1 g 0 0 300 370 re f 0 g 20 20 10 10 re f')).toEqual([1]);
  });

  test('if the page with the box cannot be read', async () => {
    const unread = (cover: string) => carriers((doc) => {
      const Im = picture(doc);
      draw(doc, [stream(doc, 'q'), stream(doc, HEAD, { Filter: 'Unknown' })], { XObject: { Im } });
      draw(doc, `${HEAD} ${cover}`, { XObject: { Im } });
    });
    expect(await unread(SOLID)).toEqual([1]);
    expect(await unread('1 g 0 0 300 290 re f')).toEqual([]);
  });

  test('and all others stay, whatever they paint around it or under it', async () => {
    const pages = (own: (index: number) => string, box: Box) => carriers((doc) => {
      const Im = picture(doc);
      for (let index = 0; index < 20; index++) draw(doc, own(index), { Font, XObject: { Im } });
    }, box);
    const table = Array.from({ length: 24 }, (_, index) => `.9 g ${20 + (index % 6) * 40} ${40 + Math.floor(index / 6) * 12} 39 11 re f`).join(' ');
    // Many programs begin every page with a white rectangle as large as the page.
    expect(await pages((index) => `1 g 0 0 300 400 re f ${HEAD} ${text(`Clause ${index}`)} ${index % 2 ? table : ''}`, COVERED)).toEqual([]);
    expect(await pages((index) => `1 g 0 0 300 400 re f ${HEAD} ${text(`Clause ${index}`)} ${index % 2 ? table : ''}`, WHOLE)).toEqual([]);
  });

  test('also if there are thousands of the same sign', async () => {
    // With nothing on top, with the same on both pages, and with something on this page only. To look at each of them for each
    // of the others would be nine million times, and take minutes.
    const signs = (...covers: string[]) => carriers((doc) => {
      const Sign = form(doc, '0 0 6 3 re f', {}, { BBox: [0, 0, 6, 3] });
      const all = Array.from({ length: 3000 }, (_, index) => `q 1 0 0 1 ${(index % 40) * 7} ${Math.floor(index / 40) * 5} cm /Sign Do Q`).join(' ');
      for (const cover of covers) draw(doc, `${all} ${cover}`, { XObject: { Sign } });
    });
    const all = '0 0 300 400 re f';
    expect(await signs('', '')).toEqual([]);
    expect(await signs(all, all)).toEqual([]);
    expect(await signs('', all)).toEqual([1]);
    expect(await signs('', '0 0 300 200 re f')).toEqual([]);
  }, 60_000);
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

  test('with the place where all of it would be, if it is a picture', async () => {
    const whole = async (build: (doc: PDFDocument) => void) => beyondOf(await opened(build), new Map([[0, [FOOT]]]), [1]).get(1)!.map(({ picture }) => picture?.map(Math.round));
    expect(await whole(tall)).toEqual([[0, -400, 300, 800]]);
    expect(await whole((doc) => {
      const Im = picture(doc);
      draw(doc, part(0), { XObject: { Im } });
      draw(doc, `0 1 1 0 0 0 cm ${part(1)}`, { XObject: { Im } });
    })).toEqual([[-400, 0, 800, 300]]);
    // A drawing may be on many canvases before it is on the page.
    expect(await whole((doc) => {
      const Page = form(doc, `${text('Maria Petrova', 60, 5)} ${text('Price list', 60, 405)}`, { Font }, { BBox: [0, 0, 300, 800] });
      for (const index of [0, 1]) draw(doc, `1 0 0 1 0 ${-400 * index} cm /Page Do`, { XObject: { Page } });
    })).toEqual([undefined]);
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

  test('also where something see-through lies over that edge', async () => {
    const Half = { ExtGState: { Half: { ca: 0.5 }, Blend: { BM: 'Multiply' } } };
    type Cover = [content: string, resources?: (doc: PDFDocument) => Dict];
    // The box goes a little beyond the end of the page, and so that much of what is under it is on the next page.
    const under = (cover: string, resources: Cover[1] = () => Half, box = FOOT, down = 0.8) => beyond((doc) => {
      const Im = picture(doc);
      const { XObject = {}, ...others } = resources(doc) as Record<string, Dict>;
      draw(doc, part(0), { XObject: { Im } });
      draw(doc, `q 1 0 0 1 0 ${-down} cm ${part(1)} Q ${cover}`, { ...others, XObject: { ...XObject, Im } });
    }, 1, [[0, box]]);
    const [edge, all, sheet] = [{ hidden: [49, 399, 151, 420], seen: WHOLE }, '0 0 300 400 re f', 'q 300 0 0 400 0 0 cm /Photo Do Q'];
    const Photo = (more: (doc: PDFDocument) => Dict = () => ({})) => (doc: PDFDocument) => ({ XObject: { Photo: picture(doc, 9, [10, 30], more(doc)) } });
    const Sheet = (doc: PDFDocument) => ({ ...Half, XObject: { Sheet: form(doc, `1 g ${all}`) } });

    // A pale sign as large as the page lets it through, and so may all that nobody can be sure of.
    const sheer: Cover[] = [
      [`/Half gs 1 g ${all}`], [`/Blend gs .5 g ${all}`], ['/Half gs /Sheet Do', Sheet],
      [sheet, Photo((doc) => ({ SMask: picture(doc, 5) }))], [sheet, Photo((doc) => ({ Mask: picture(doc, 5) }))], [sheet, Photo(() => ({ ImageMask: true }))],
      ['q 340 9 -9 440 -20 -20 cm /Photo Do Q', Photo()], [`q -300 -99 m 600 -99 l 150 1500 l h W n 1 g ${all} Q`],
      [`/OC /Layer BDC 1 g ${all} EMC`, (doc) => ({ Properties: { Layer: doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Cover') })) } })],
    ];
    for (const [cover, resources] of sheer) expect(await under(cover, resources), cover).toEqual([edge]);
    for (const [cover, resources] of [[`1 g ${all}`], ['/Sheet Do', Sheet], [sheet, Photo()]] as Cover[]) expect(await under(cover, resources), cover).toEqual([]);

    // Through it the edge of a white margin can be seen as well. And what it lies on may be half to be seen, but then it still has an edge beside it.
    const margin = '1 g 0 370 300 30 re f';
    expect(await under(`${margin} /Half gs ${all}`)).toEqual([{ hidden: [49, 398, 151, 420], seen: [0, 0, 300, 370] }]);
    expect(await under(`/Half gs ${margin}`)).toEqual([{ hidden: [49, 398, 151, 420], seen: [0, 0, 300, 370] }, edge]);
    const both = await under(`${margin} /Half gs 0 200 300 160 re f`, undefined, [50, 0, 150, 40], 60);
    expect(both).toContainEqual({ hidden: [49, 339, 151, 361], seen: [0, 360, 300, 370] });
    expect(both).toContainEqual({ hidden: [49, 369, 151, 381], seen: [0, 0, 300, 370] });
    // One of them may hide all the same, as a thick line does, and another one lies on top of that.
    expect(await under(`30 w 1 G 0 385 m 300 385 l S /Half gs 1 g ${all}`)).toContainEqual({ hidden: [49, 398, 151, 420], seen: [0, 0, 300, 370] });
    // What the page shows only through something like that is not shown, and so no other place on it may tell of that.
    expect(await under(`q 0 0 300 370 re W n 1 0 0 1 0 -200 cm ${part(1)} Q /Half gs 1 g 0 0 300 370 re f`)).toContainEqual(edge);
  });

  test('and outside that edge, if something on top of it ends right there', async () => {
    // Neither of them takes up the pixels at the edge, so a little of what is hidden comes through in those.
    const cut = (cover: string, more = '') => beyond((doc) => {
      const Im = picture(doc);
      draw(doc, part(0), { XObject: { Im } });
      draw(doc, `q 20 30 260 340 re W n 1 0 0 1 0 -40 cm ${part(1)} Q ${cover} ${more}`, { XObject: { Im } });
    }, 1, [[0, FOOT]]);
    const below = { hidden: [49, 359, 151, 381], seen: [20, 30, 280, 350] };
    expect(await cut('1 g 20 350 260 20 re f')).toEqual([below, { hidden: [50, 360, 150, 370], seen: [0, 370, 300, 390] }]);
    // Not if it goes on over the edge, not where something else does, and there is nothing beside the page.
    expect(await cut('1 g 20 350 260 21.5 re f')).toEqual([below]);
    expect(await cut('1 g 20 350 260 20 re f', '1 g 100 360 200 40 re f')).toContainEqual({ hidden: [50, 360, 150, 370], seen: [0, 370, 100, 390] });
    expect(await beyond((doc) => {
      const Im = picture(doc);
      draw(doc, part(0), { XObject: { Im } });
      draw(doc, `q 1 0 0 1 0 -10 cm ${part(1)} Q 1 g 0 380 300 20 re f`, { XObject: { Im } });
    }, 1, [[0, FOOT]])).toEqual([{ hidden: [49, 389, 151, 411], seen: [0, 0, 300, 380] }]);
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
 * and cut again, in the content of the page and in drawings, and with something painted over it or under it at any of these
 * steps. Whether some place of the picture can be seen on a page is asked here in the plainest way: by going from step to
 * step, from the picture to the page.
 */
test.each([
  ['', 0, 0],
  [', also if other things are painted over it', 0.5, 0],
  [', also if some of those are sheer', 0.8, 0.6],
])('of pages made at random, all those are named that do not show what is under the box, and no others, and where it lies beside what they show%s', async (_, share, sheer) => {
  let seed = 1;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const between = (from: number, to: number) => from + next() * (to - from);
  /** An upright rectangle, or one that is turned a little, in the measures of its step. If it is sheer, half of what is under it shines through. */
  interface Cover { matrix: Matrix; box: Box; isTurned: boolean; isSheer: boolean }
  interface Step { matrix: Matrix; cut: Box; isDrawing: boolean; over?: Cover[]; under?: Cover[] }
  const UNCUT: Box = [-9999, -9999, 9999, 9999];
  const covers = (): Cover[] => Array.from({ length: Number(next() < share) }, () => {
    const [isTurned, isSheer] = [next() < 0.3, next() < sheer];
    const [across, up] = isTurned ? [Math.cos(between(0, 3)), Math.sin(between(0, 3))] : [1, 0];
    // A pale sign is often as large as the page.
    const most = isSheer ? 400 : 90;
    return { matrix: [across, up, -up, across, between(0, 280), between(0, 380)], box: [0, 0, between(10, most), between(10, most)], isTurned, isSheer };
  });

  const step = (): Step => {
    const [across, up] = [between(0.7, 1.4), between(0.7, 1.4)].map((scale) => (next() < 0.2 ? -scale : scale)) as [number, number];
    // What is turned or mirrored comes back to where the page is.
    const matrix = times(next() < 0.2 ? [0, up, across, 0, 0, 0] : [across, 0, 0, up, 0, 0], [1, 0, 0, 1, between(-80, 80), between(-80, 80)]);
    const [left, bottom] = moved(WHOLE, matrix);
    const [x, y] = [between(-100, 150), between(-100, 200)];
    return {
      matrix: times(matrix, [1, 0, 0, 1, Math.min(0, -left), Math.min(0, -bottom)]), isDrawing: next() < 0.5,
      cut: next() < 0.5 ? [x, y, x + between(50, 400), y + between(50, 500)] : UNCUT,
      ...(share && { over: covers(), under: covers() }),
    };
  };
  const steps = (): Step[] => {
    const [width, height] = [between(100, 900), between(100, 900)];
    const size: Matrix = [width, 0, 0, height, between(-width / 2, WIDTH / 2), between(-height / 2, HEIGHT / 2)];
    const own: Step[] = share ? [{ matrix: SAME, cut: UNCUT, isDrawing: false, over: covers(), under: covers() }] : [];
    return [...own, ...Array.from({ length: next() * 4 }, step), { matrix: size, cut: [0, 0, 1, 1], isDrawing: false }];
  };
  const painted = (all: Cover[] = []) => all.map(({ matrix, box: [, , width, height], isSheer }) => `q ${isSheer ? '/Half gs' : ''} ${matrix.join(' ')} cm 0 0 ${width} ${height} re f Q`).join(' ');
  const ExtGState = { Half: { ca: 0.5 } };
  const written = (doc: PDFDocument, Im: PDFRef, all: Step[]) => all.reduceRight<[content: string, resources: Dict]>(([inner, resources], { matrix, cut, isDrawing, over, under }) => {
    const content = `${painted(under)} ${inner} ${painted(over)}`;
    if (isDrawing) return ['/X Do', { ExtGState, XObject: { X: form(doc, content, resources, { Matrix: matrix, BBox: cut }) } }];
    const [left, bottom, right, top] = cut;
    return [`q ${matrix.join(' ')} cm ${left} ${bottom} ${right - left} ${top - bottom} re W n ${content} Q`, resources];
  }, ['/Im Do', { ExtGState, XObject: { Im } }]);
  const canBeSeen = (all: Step[], place: Point): boolean => {
    let now = place;
    for (const { matrix, cut } of all.toReversed()) {
      if (!holds(cut, now)) return false;
      now = at(now, matrix);
    }
    return holds(WHOLE, now);
  };
  /** The edges of a rectangle, so many points of the page further out on each side. */
  const wider = ([left, bottom, right, top]: Box, by: number, whole: Matrix): Box => {
    const [across, up] = [Math.hypot(whole[0], whole[1]), Math.hypot(whole[2], whole[3])];
    return [left - by / across, bottom - by / up, right + by / across, top + by / up];
  };
  /** Whether something lies on top of a place of the picture, by so many points of the page from the edge of what can be seen of it. Not each of them may count. */
  const isCovered = (all: Step[], place: Point, by: number, counts = (_: Cover) => true): boolean => {
    const wholes = all.reduce<Matrix[]>((known, { matrix }) => [...known, times(matrix, known.at(-1) ?? SAME)], []);
    const places = all.reduceRight<Point[]>((known, _, index) => [index === all.length - 1 ? place : at(known[0]!, all[index + 1]!.matrix), ...known], []);
    // A cover is cut like all that is in the same step.
    return all.some(({ over = [] }, index) => over.some((cover) => counts(cover) && holds(wider(cover.box, -by, times(cover.matrix, wholes[index]!)), at(places[index]!, inverse(cover.matrix)!)))
      && all.slice(0, index + 1).every(({ cut }, outer) => holds(wider(cut, -by, wholes[outer]!), places[outer]!)) && holds(wider(WHOLE, -by, SAME), at(places[0]!, all[0]!.matrix)));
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

  let [stayed, became, beside, unsure] = [0, 0, 0, 0];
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
    const expected = others.filter((other) => {
      if (places.length === 0) return false;
      if (sizeOf(wholes[other]!) < sizeOf(wholes[index]!) / 2 || !inPicture.every((place) => canBeSeen(all[other]!, place))) return true;
      if (!share) return false;
      // What lies on top of it may be smaller than the way from one of these places to the next. So here are some all over that as well.
      const [own, whole] = [all[other]!, wholes[other]!];
      const onCovers = own.flatMap(({ over = [] }, step) => over.flatMap(({ matrix, box: [, , width, height] }) => {
        const toPage = times(matrix, own.slice(0, step + 1).reduceRight((sum, { matrix }) => times(sum, matrix), SAME));
        return Array.from({ length: 21 * 21 }, (_, count): Point => at([((count % 21) / 20) * width, (Math.floor(count / 21) / 20) * height], toPage));
      })).map((place) => at(place, inverse(whole)!)).filter((place) => {
        const [x, y] = at(place, wholes[index]!);
        return Math.abs(x - (left + right) / 2) <= across / 2 && Math.abs(y - (bottom + top) / 2) <= up / 2;
      });
      const some = [...inPicture, ...onCovers];
      if (some.some((place) => isCovered(own, place, 0.6))) return true;
      // As narrow as a line, or only a corner between two of these places: that may count or not.
      if (some.some((place) => isCovered(own, place, -0.5)) || own.some(({ over = [] }) => over.length > 0) && found.includes(other)) {
        unsure++;
        return found.includes(other);
      }
      return false;
    });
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
        if (!share && (inside < -0.1 && !isBeyond || inside > 1 && isBeyond)) expect.fail(`${place} of ${index} on ${other}, ${inside} inside: ${JSON.stringify(edges)}`);
        if (isBeyond) beside++;
      }

      // Where a place that is hidden there touches one that can be seen, the two are named together. What lies on top may be
      // turned, but then its edge is none of these. And what is seen through something sheer has edges as well.
      const back = inverse(wholes[other]!)!;
      const isSeen = (place: Point, by = 0, counts?: (cover: Cover) => boolean) => canBeSeen(all[other]!, at(place, back)) && !isCovered(all[other]!, at(place, back), by, counts);
      const around = ([x, y]: Point, far: number): Point[] => Array.from({ length: 8 }, (_, turn) => [x + far * Math.round(Math.cos(turn * Math.PI / 4)), y + far * Math.round(Math.sin(turn * Math.PI / 4))]);
      for (const place of inPicture.map((one) => at(one, wholes[other]!))) for (const near of around(place, 2)) for (const isThrough of [false, true]) {
        if (isSeen(place, 0.2, ({ isTurned, isSheer }) => !isTurned && !(isThrough && isSheer)) || !isSeen(near, -0.2, ({ isSheer }) => !(isThrough && isSheer))) continue;
        if (!edges.some(({ hidden, seen }) => holds(hidden, place) && holds(seen, near))) expect.fail(`${place} of ${index} on ${other} beside ${near}${isThrough ? ', through something sheer' : ''}: ${JSON.stringify(edges)}`);
      }
      const isUnder = (place: Point) => holds(wider(overlap(shown[index]!, box), 0.1, SAME), at(at(place, back), wholes[index]!));
      for (const { hidden, seen } of edges) {
        const [from, low, to, high] = overlap(hidden, seen);
        if (from >= to || low >= high) continue;
        const middle: Point = [(from + to) / 2, (low + high) / 2];
        if (![0, 0.4, 0.8, 1.2, 1.6].some((far) => around(middle, far).some((place) => isUnder(place) && !isSeen(place, -0.2)))) expect.fail(`Nothing is hidden at ${middle} of ${other}, ${index}: ${JSON.stringify({ hidden, seen })}`);
      }
    }
  }
  expect(Math.min(stayed, became, beside)).toBeGreaterThan(1000);
  expect(unsure).toBeLessThan(10);
});
