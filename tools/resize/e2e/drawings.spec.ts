import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { ageBrowser, expect, readFont, readZip, test, textFile, type Looks, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const [RED, GREEN] = ['#c03030', '#30a050'];
const NS = 'xmlns="http://www.w3.org/2000/svg"';
/** The left half is red, and the right one green. */
const halves = (side: number) =>
  `<rect width="${side}" height="${side}" fill="${RED}"/><rect x="${side}" width="${side}" height="${side}" fill="${GREEN}"/>`;
const svg = (content = halves(20), attributes = 'width="40" height="20"') => `<svg ${NS} ${attributes}>${content}</svg>`;
/** A web page in a drawing. Chrome and Safari do not let anybody read a canvas with one on it. */
const webPage = (content = '') => `<foreignObject width="40" height="20"><div xmlns="http://www.w3.org/1999/xhtml">${content}</div></foreignObject>`;

/** A photo that is not packed, with three bytes for a pixel. The left half of it is red as well, and the right one green. */
function photo(width: number, height: number): string {
  // The size of the file, where the pixels begin, how long the rest of this is, and one layer of 24 bits.
  const numbers = [54 + width * height * 3, 0, 54, 40, width, height, 1 + (24 << 16), 0, 0, 0, 0, 0, 0];
  // From blue to red.
  const line = Buffer.concat(['3030c0', '50a030'].map((color) => Buffer.alloc((width / 2) * 3, color, 'hex')));
  const bytes = Buffer.concat([Buffer.from('BM'), Buffer.from(new Uint32Array(numbers).buffer), ...Array.from({ length: height }, () => line)]);
  return `data:image/bmp;base64,${bytes.toString('base64')}`;
}

const image = (address: string) => `<image width="40" height="20" href="${address}"/>`;

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const downloadAll = (page: Page) => page.getByRole('button', { name: 'Download all' });

/** Turns each drawing into a picture of 440 by 220, and looks whether the halves have their colours. */
async function expectHalves(page: Page, site: Site, looks: Looks, drawings: TestFile[]): Promise<void> {
  // From the disk, because with heavy ones the page stands still for seconds while it is given them in any other way.
  await site.giveFromDisk(drawings);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.getByLabel('Longest side up to').fill('440');
  const saved = readZip(await site.download(downloadAll(page)));
  expect(saved.map(({ name }) => name)).toEqual(drawings.map(({ name }) => name.replace(/svgz?$/, 'png')));
  for (const file of saved) {
    const look = await looks.picture(file);
    expect([look.width, look.height], file.name).toEqual([440, 220]);
    // Solid up to the edges: with a line to see through, it would be larger or smaller than the drawing.
    expect(look.part({ x: 0, y: 0, width: 219, height: 220 }), file.name).toLookLike(RED);
    expect(look.part({ x: 221, y: 0, width: 219, height: 220 }), file.name).toLookLike(GREEN);
  }
}

test('a drawing opens as it is meant to look, however its file is written', async ({ page, site, looks }) => {
  const drawings: TestFile[] = [
    textFile('plain.svg', svg()),
    textFile('millimetres.svg', svg(halves(20), 'width="40mm" height="20mm" viewBox="0 0 40 20"')),
    // Neither of these says how many pixels it has. The first one at least tells its shape.
    textFile('proportions.svg', svg(halves(20), 'width="1em" viewBox="0 0 40 20"')),
    textFile('no-size.svg', svg(halves(150), '')),
    { name: 'packed.svgz', bytes: gzipSync(svg()) },
    { name: 'utf-16.svg', bytes: Buffer.from(`\ufeff<?xml version="1.0" encoding="UTF-16"?>${svg()}`, 'utf16le') },
    textFile('doctype.svg', '\ufeff<!-- Not a drawing yet -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "svg11.dtd" '
      + `[<!ENTITY red "${RED}">]>${svg(halves(20).replace(RED, '&red;'))}`),
    // Copied out of a web page, where it had its place, and needed no names for what is in it.
    textFile('copied.svg', '\n<svg viewBox="0 0 40 20" style="position:absolute;margin:30px;max-width:40px">'
      + `<defs><g id="a">${halves(20)}</g></defs><use xlink:href="#a"/><title>a&nbsp;b</title></svg>`),
    textFile('dark.svg', svg(`${halves(20)}<style>@media (prefers-color-scheme: dark) { rect { fill: #000 } }</style>`)),
    // Firefox does not wait for a photo in a drawing in a drawing.
    textFile('in-another.svg', svg(image(`data:image/svg+xml;base64,${Buffer.from(svg(image(photo(400, 200)))).toString('base64')}`))),
    textFile('web-page.svg', svg(halves(20) + webPage())),
    // One pattern in another, and two that are in each other. Browsers leave out what is inside of itself.
    textFile('patterns.svg', svg(`${halves(20)}<pattern id="a" width="1" height="1"><path d="M0 0h9v9" fill="${RED}"/></pattern>
      ${['ba', 'cd', 'dc'].map(([id, other]) => `<pattern id="${id}" width="1" height="1"><path d="M0 0h9v9" fill="url(#${other})"/></pattern>`).join('')}
      <path d="M2 2h9v9" fill="url(#b)"/><path d="M2 2h9v9" fill="url(#c)"/>`)),
    // A thousand areas of a map with the same hatch. Counted one by one, these would be too many lines.
    textFile('map.svg', svg(`${halves(20)}<pattern id="a" width="1" height="1">${`<path d="M0 0h9" stroke="${RED}"/>`.repeat(300)}</pattern>
      ${'<path d="M2 2h1v1" fill="url(#a)"/>'.repeat(1000)}`)),
    // Nothing of it is there at first, and then it comes.
    textFile('moving.svg', svg(`<style>@keyframes come { to { opacity: 1 } } rect { opacity: 0; animation: come 1s 2s forwards }</style>${halves(20)}`)),
  ];
  // Nothing here needs what only newer browsers can do.
  await ageBrowser(page);
  await site.open('/resize', { scheme: 'dark' });
  await expectHalves(page, site, looks, drawings);
  await expect(page.getByText('An animation becomes a still image.')).toHaveCount(1);
  await expect(row(page, 'plain.svg').getByText('SVG', { exact: true })).toBeVisible();
});

test('what goes by the size of a drawing goes by its own, not by that of the picture', async ({ page, site, looks }) => {
  await site.open('/resize');
  await expectHalves(page, site, looks, [
    // It stays as wide as it is however large the drawing is shown. Plotly draws every line of a chart like this.
    textFile('line.svg', svg(`<rect width="40" height="20" fill="${GREEN}"/>
      <path d="M10 0v20" stroke="${RED}" stroke-width="20" vector-effect="non-scaling-stroke"/>`)),
    textFile('narrow.svg', svg(`${halves(20)}<style>@media (min-width: 41px) { rect { fill: #000 } }</style>`)),
    textFile('window.svg', svg(`<rect width="40" height="20" fill="${GREEN}"/><rect style="width: 50vw; height: 100vh" fill="${RED}"/>`)),
    // At the size of the picture it would be one of 200 pixels, and there Safari gives up.
    textFile('blur.svg', svg(`<filter id="f"><feGaussianBlur stdDeviation="4"/></filter>
      <path d="M-20-20h80v60h-80z" fill="${GREEN}" filter="url(#f)"/><path d="M0 0h20v20h-20z" fill="${RED}"/>`)),
    // What is to be seen of it is as high as it is wide, and stands on the left.
    textFile('fitted.svg', svg(halves(20), 'width="40" height="20" viewBox="0 0 20 20" preserveAspectRatio="xMinYMid meet"')),
  ]);
});

test('a heavy drawing does not hold the page', async ({ page, site, looks, browserName }) => {
  // It reads a long attribute from its beginning again with every piece of the file, and took half a minute for this photo.
  test.skip(browserName !== 'firefox', 'Only Firefox ever stood still');
  await site.open('/resize');
  const pauses = await page.evaluateHandle(() => {
    const pauses = { longest: 0 };
    let last = performance.now();
    setInterval(() => {
      pauses.longest = Math.max(pauses.longest, performance.now() - last);
      last = performance.now();
    }, 20);
    return pauses;
  });
  await expectHalves(page, site, looks, [
    // Ten megabytes.
    textFile('photo.svg', svg(image(photo(2600, 1300)))),
    // draw.io puts all of its own file into a drawing.
    textFile('draw-io.svg', svg(halves(20), `width="40" height="20" content="${'&lt;mxCell id=&quot;1&quot;&gt;'.repeat(300_000)}"`)),
  ]);
  expect(await pauses.evaluate(({ longest }) => longest)).toBeLessThan(3000);
});

test('nothing is left out of a heavy drawing', async ({ page, site, looks }) => {
  await site.open('/resize');
  await expectHalves(page, site, looks, [
    // As Illustrator writes it: with names of its own, and the photo in short lines.
    textFile('names.svg', `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "svg11.dtd" [<!ENTITY width "40">]>${
      svg(image(photo(400, 200).replace(/.{76}/g, '$&\n')).replace('40', '&width;'))}`),
    // Safari left out a large one here.
    textFile('web-page.svg', svg(webPage(`<img style="display: block; width: 40px; height: 20px" src="${photo(800, 400)}"/>`))),
    // So large that it is drawn in another way, with less of it in the memory at once.
    textFile('large.svg', svg(`${halves(20)}<desc>${'A word or two. '.repeat(1_200_000)}</desc>`)),
  ]);
});

test('it is as large and as sharp as it is asked to be', async ({ page, site, looks }) => {
  await site.open('/resize');
  // An icon, with lines a hundredth as wide as itself. 3000 / 18.3 * 18.3 is a little less than 3000 for a computer.
  const lines = '<path d="M12 0v24M0 12h24" stroke="#3050c0" stroke-width=".24"/>';
  await site.give([
    textFile('icon.svg', svg(lines, 'width="18.3" height="18.3" viewBox="0 0 24 24"')),
    // 151.18 by 75.59 pixels. Firefox draws only a part of the last one, and that would be a line to see through at the edge.
    textFile('millimetres.svg', svg(halves(20), 'width="40mm" height="20mm" viewBox="0 0 40 20"')),
  ]);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.getByLabel('Longest side up to').fill('3000');
  await expect(row(page, 'icon.svg').getByText('3000 × 3000')).toBeVisible();

  const [icon, millimetres] = await Promise.all(readZip(await site.download(downloadAll(page))).map((file) => looks.picture(file)));
  expect([icon!.width, icon!.height]).toEqual([3000, 3000]);
  for (const x of [1486, 1513]) expect(icon!.at(x, 700)).toBeColor('#3050c0');
  for (const x of [1483, 1516]) expect(icon!.at(x, 700)).toBe('#00000000');
  expect([millimetres!.width, millimetres!.height]).toEqual([3000, 1500]);
  for (const [x, y] of [[0, 0], [700, 1499]] as const) expect(millimetres!.at(x, y)).toBe(RED);
  for (const [x, y] of [[2999, 700], [2999, 1499]] as const) expect(millimetres!.at(x, y)).toBe(GREEN);
});

test('it says which fonts of its letters are not there', async ({ page, site, browserName }) => {
  const letters = (attributes: string, words = 'Name') => `<text y="15" ${attributes}>${words}</text>`;
  const sheet = (css: string) => `<style>${css}</style>`;
  /** Every computer has this one, because it is in the drawing. */
  const own = sheet(`@font-face { font-family: 'Own Font'; src: url(data:font/ttf;base64,${Buffer.from(readFont()).toString('base64')}) }`);
  const nowhere = / the font Nowhere Sans, so the text in this drawing looks different\./;
  const drawings: [name: string, content: string, said: RegExp | null][] = [
    // As PowerPoint writes it. The last one stands for any font without serifs, and that is not the one that was meant.
    ['attribute.svg', letters('font-family="Nowhere Sans,Nowhere Sans_MSFontService,sans-serif"'), nowhere],
    ['two.svg', letters('font-family="Nowhere Sans"') + letters('font-family="Nowhere &amp; Sons"'), / the fonts Nowhere Sans and Nowhere & Sons, so /],
    ['short-form.svg', `<g style="font: italic 700 12px/1.5 'Nowhere Sans'">${letters('font-family="inherit"')}</g>`, nowhere],
    // Illustrator gives everything a class, and that counts more than what is said of all letters.
    ['sheet.svg', `${own}${sheet(`@namespace s url(http://www.w3.org/2000/svg); .st0, .st1 { font-family: 'NowhereSans-Bold' }
      text, s|text { font-family: 'Own Font' }`)}${letters('class="st1"')}`, / the font NowhereSans-Bold, so /],
    // As draw.io writes it.
    ['web-page.svg', own + webPage('<p style="font-family: Own Font"><font face="Nowhere Sans">Name</font></p>'), nowhere],
    // Excalidraw used to do this: the font is in a file on its site.
    ['elsewhere.svg', sheet('@font-face { font-family: Virgil; src: url(Virgil.woff2) }') + letters('font-family="Virgil"'), / the font Virgil, so /],
    // As CorelDRAW writes it. Only Safari knows a font that is made of drawings.
    ['corel.svg', `<font id="F"><font-face font-family="Nowhere Sans" units-per-em="9"/><glyph unicode="N" horiz-adv-x="9" d="M0 0h9v9"/></font>
      ${sheet('@font-face { font-family: Nowhere Sans; src: url(#F) format(svg) }')}${letters('font-family="Nowhere Sans"')}`,
    browserName === 'webkit' ? null : nowhere],

    ['general.svg', ['sans-serif', 'monospace, Nowhere Sans', 'system-ui'].map((name) => letters(`font-family="${name}"`)).join('')
      + letters('style="font-family: var(--font, Nowhere Sans)"'), null],
    ['second.svg', own + letters('font-family="Nowhere Sans, Own Font"'), null],
    // Nobody sees what there is in these fonts.
    ['unused.svg', `${sheet('.gone { font-family: Nowhere Sans }')}${letters('')}
      <g font-family="Nowhere Sans"><title>Name</title>${webPage('<style>p { font-family: serif }</style><p>Name</p>')}</g>`, null],
    ['hidden.svg', `${sheet('.st0 { display: none }')}<g class="st0"><g style="display: inline">${letters('font-family="Nowhere Sans"')}</g></g>
      ${letters('visibility="hidden" font-family="Nowhere Sans"')}`, null],
  ];
  await ageBrowser(page);
  await site.open('/resize');
  await site.give(drawings.map(([name, content]) => textFile(name, svg(halves(20) + content))));
  await expect(downloadAll(page)).toBeEnabled();
  for (const [name, , said] of drawings) {
    await expect(row(page, name).locator('p', { hasText: /^This browser does not have/ }), name).toHaveText(said ? [said] : []);
  }
});

test('no script in it runs, and it gets nothing from anywhere', async ({ page, site, looks, baseURL }, { project }) => {
  // For each `on…` it says that it did not run it. Edge does not run it either, and says nothing.
  if (project.name === 'chromium') site.expectError(/inline event handler|\(script-src-attr\)/);
  const asked: string[] = [];
  const away = createServer((request, response) => {
    asked.push(request.url!);
    response.end();
  });
  await new Promise<void>((resolve) => away.listen(0, '127.0.0.1', resolve));
  page.on('request', (request) => request.url().includes('/hit') && asked.push(request.url()));
  page.on('dialog', (dialog) => asked.push(dialog.message()));
  try {
    const elsewhere = [`http://127.0.0.1:${(away.address() as AddressInfo).port}`, baseURL!];
    const script = (name: string) => `document.querySelector('rect').remove();alert('${name}');console.error('${name}');parent.document.title='${name}'`;
    const hostile = `
      <script>${script('script')}</script>
      <image href="x" onerror="${script('onerror')}"/>
      <animate attributeName="x" dur="1s" onbegin="${script('onbegin')}"/>
      ${elsewhere.map((address) => `
        <script href="${address}/hit-script"/><image href="${address}/hit-image"/><use href="${address}/hit-use#a"/>
        <style>@import url(${address}/hit-import); @font-face { font-family: F; src: url(${address}/hit-font) } text { fill: url(${address}/hit-paint#a) }</style>
        <text font-family="F">a</text><filter id="f"><feImage href="${address}/hit-filter"/></filter><path filter="url(#f)" d="M0 0h1v1"/>`).join('')}`;
    const html = webPage(`<script>${script('page')}</script>${elsewhere.map((address) => `
      <img src="${address}/hit-img" onerror="${script('img')}"/><iframe src="${address}/hit-frame"></iframe><link rel="stylesheet" href="${address}/hit-link"/>
      <object data="${address}/hit-object"></object>`).join('')}`);
    const before = `<?xml-stylesheet href="${elsewhere[0]}/hit-sheet"?><!DOCTYPE svg SYSTEM "${elsewhere[0]}/hit-rules">`;
    const attributes = `width="40" height="20" onload="${script('onload')}"`;

    await site.open('/resize');
    await site.give([
      textFile('hostile.svg', before + svg(hostile + halves(20), attributes)),
      textFile('hostile-page.svg', before + svg(hostile + html + halves(20), attributes)),
    ]);
    const saved = readZip(await site.download(downloadAll(page)));
    for (const file of saved) {
      const look = await looks.picture(file);
      expect(look.at(550, 550), file.name).toBeColor(RED);
      expect(look.at(1650, 550), file.name).toBeColor(GREEN);
    }
    expect(saved).toHaveLength(2);
    await expect(page).toHaveTitle('Resize and convert images · jackofsome');
    await expect(page.getByText('Some pictures in this drawing are in other files, and those are not here.')).toHaveCount(2);
    expect(asked).toEqual([]);
  } finally {
    away.close();
  }
});

test('one that cannot be drawn is refused with the reason, and does not keep the others waiting', async ({ page, site, browserName }) => {
  site.expectError(/^console\.error: Error: (cutOff|mistake|endless|blank|lacksPictures)$/);
  if (browserName === 'firefox') site.expectError(/XML Parsing Error/);
  /** Nine levels, each of which asks ten times for the one before. */
  const levels = (write: (before: string, level: number) => string, before: (level: number) => string) =>
    Array.from({ length: 9 }, (_, level) => write(before(level).repeat(10), level + 1)).join('');
  const uses = levels((before, level) => `<g id="n${level}">${before}</g>`, (level) => `<use href="#n${level}"/>`);
  const names = levels((before, level) => `<!ENTITY n${level} "${before}">`, (level) => `&n${level};`);
  /** Patterns in patterns, and the like. What one of them is made of may stand elsewhere in the file. */
  const nested = (kind: string, asks: string, isElsewhere = false) => {
    const one = (content: string, level: number) => `<${kind} id="n${level}" width="1" height="1">${content}</${kind}>`;
    const other = (content: string, level: number) => `<g id="g${level}">${content}</g>${one(`<use href="#g${level}"/>`, level)}`;
    const part = (level: number) => `<path d="M0 0h9v9h9" ${asks}="url(#n${level})"/>`;
    return svg(one('<path d="M0 0h9v9h9"/>', 0) + levels(isElsewhere ? other : one, part) + part(9));
  };
  const REPEATS = /^This drawing repeats its parts so many times/;
  const MISTAKE = /^There is a mistake in this drawing/;
  const EMPTY = /^There is nothing to see in this drawing\.$/;
  const refused: [TestFile, RegExp][] = [
    // Ten lines that ask for a thousand million squares. A browser that has begun with them never comes back.
    [textFile('uses.svg', svg(`<rect id="n0" width="1" height="1"/>${uses}<use href="#n9"/>`)), REPEATS],
    [textFile('patterns.svg', nested('pattern', 'fill')), REPEATS],
    [textFile('motifs.svg', nested('pattern', 'fill', true)), REPEATS],
    [textFile('masks.svg', nested('mask', 'mask')), REPEATS],
    [textFile('clip-paths.svg', nested('clipPath', 'clip-path')), REPEATS],
    [textFile('markers.svg', nested('marker', 'marker-mid')), REPEATS],
    // Three lines, each with the one before at all of its ten thousand corners.
    [textFile('lines.svg', svg([0, 1, 2, 3].map((level) => `<marker id="n${level + 1}"><path d="M0 0${'h1v1h1v1'.repeat(level ? 9000 : 0)}"
      marker-mid="url(#n${level})"/></marker>`).join('') + '<path d="M0 0h9v9h9" marker-mid="url(#n4)"/>')), REPEATS],
    // The same with letters. Firefox 115 does not stop by itself there, and some browsers do even at one long name five hundred times.
    [textFile('names.svg', `<!DOCTYPE svg [<!ENTITY n0 "ha">${names}]>${svg('<text y="9">&n9;</text>')}`), REPEATS],
    [textFile('long-name.svg', `<!DOCTYPE svg [<!ENTITY n "${'ha '.repeat(10_000)}">]>${svg(`<text y="9">${'&n;'.repeat(500)}</text>`)}`), new RegExp(`${REPEATS.source}|${MISTAKE.source}`)],
    [textFile('mistake.svg', svg(`${halves(20)}<g><path></g>`)), MISTAKE],
    [textFile('half.svg', svg().slice(0, 100)), /^The file is not complete/],
    [textFile('empty.svg', svg('<defs><rect width="9" height="9"/></defs>')), EMPTY],
    [textFile('later.svg', svg('<rect width="9" height="9" opacity="0"><animate attributeName="opacity" to="1" begin="9s" dur="1s"/></rect>')), EMPTY],
    // Saved by a program that was told to leave the photo out.
    [textFile('linked.svg', svg('<image width="40" height="20" href="photo.jpg"/>')), /^Some pictures in this drawing are in other files/],
  ];
  await site.open('/resize');
  await site.give([...refused.map(([file]) => file), textFile('fine.svg', svg())]);
  await expect(row(page, 'fine.svg').getByText('2200 × 1100')).toBeVisible();
  for (const [{ name }, reason] of refused) await expect(row(page, name).getByRole('alert')).toHaveText(reason);
});
