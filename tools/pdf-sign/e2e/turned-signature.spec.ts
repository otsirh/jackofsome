import { expect, png, quarters, rawPdf, test, type Look } from '@jackofsome/e2e';

// A picture tells how it stands by the colours in its quarters: here clockwise from the top left one.
const COLORS = ['#c02020', '#209040', '#2040c0', '#d0a000'];
const [topLeft, topRight, bottomRight, bottomLeft] = COLORS as [string, string, string, string];
const { bytes } = png('signature.png', 240, 80, quarters(topLeft, topRight, bottomLeft, bottomRight));
const signature = JSON.stringify({ src: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`, width: 240, height: 80 });
const SIZE = 400;
/** From the lower left corner of the page. The ones to the left are high, and the ones to the right are wide. */
const FIELDS = { high: [40, 220, 80, 340], alsoHigh: [40, 60, 80, 180], wide: [200, 300, 320, 340], alsoWide: [200, 60, 320, 100] };
type Name = keyof typeof FIELDS;

/** A square page with a field for a signature in each of these places, turned against the clock by what is given for it. */
function form(rotate: number, turns: Record<Name, number | undefined>) {
  const names = Object.keys(FIELDS) as Name[];
  const ids = names.map((_, index) => `${10 + index} 0 R`).join(' ');
  return rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ids}] >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${SIZE} ${SIZE}] /Rotate ${rotate} /Annots [${ids}] >>`,
    ...Object.fromEntries(names.map((name, index) => {
      const turned = turns[name] === undefined ? '' : `/MK << /R ${turns[name]} >>`;
      return [10 + index, `<< /Type /Annot /Subtype /Widget /FT /Sig /F 4 /T (${name}) /Rect [${FIELDS[name].join(' ')}] ${turned} >>`];
    })),
  });
}

/** How far the picture in this field is turned clockwise, as it is seen, and whether it fills the field. */
function turnIn(look: Look, name: Name, rotate: number) {
  const [left, bottom, right, top] = FIELDS[name] as [number, number, number, number];
  const [x, y, width, height] = rotate === 0 ? [left, SIZE - top, right - left, top - bottom] : [bottom, left, top - bottom, right - left];
  const scale = look.width / SIZE;
  const seen = [[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]].map(([across, down]) =>
    look.at(Math.round((x + across! * width) * scale), Math.round((y + down! * height) * scale)));
  return [0, 1, 2, 3].find((quarter) => seen.every((color, at) => isLike(color, COLORS[(at - quarter + 4) % 4]!)));
}
const channels = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
const isLike = (color: string, other: string) => channels(color).every((value, at) => Math.abs(value - channels(other)[at]!) < 40);

// Against the clock in the file, and here in quarters with it. Upright in a field that is high, a picture is too small to fill it.
for (const [title, rotate, turns, quarterTurns] of [
  ['in a field that the form has turned', 0, { high: 90, alsoHigh: 270, wide: 180, alsoWide: undefined }, { high: 3, alsoHigh: 1, wide: 2, alsoWide: 0 }],
  ['in a field on a turned page', 90, { high: undefined, alsoHigh: 90, wide: 0, alsoWide: 180 }, { high: 0, alsoHigh: 0, wide: undefined, alsoWide: 3 }],
] as const) {
  test(`a signature stands the way it is read ${title}`, async ({ page, site, looks }) => {
    await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': signature } });
    await site.drop(form(rotate, turns));
    for (const name of Object.keys(FIELDS)) await page.getByRole('button', { name: `Sign here: ${name}`, exact: true }).click();
    await expect(page.getByText('Sign here', { exact: true })).toHaveCount(0);
    // None of them is in the hand, with a frame around it.
    await page.getByRole('region', { name: 'Page 1', exact: true }).click({ position: { x: 5, y: 5 } });
    const onScreen = await looks.screen(page.getByRole('region', { name: 'Page 1', exact: true }));
    const inFile = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })), { scale: 2 });
    for (const name of Object.keys(FIELDS) as Name[]) {
      expect.soft(turnIn(onScreen, name, rotate), `“${name}” on the screen`).toBe(quarterTurns[name]);
      expect.soft(turnIn(inFile, name, rotate), `“${name}” in the file`).toBe(quarterTurns[name]);
    }
  });
}
