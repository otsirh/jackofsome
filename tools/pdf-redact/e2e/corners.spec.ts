import { expect, pdf, test } from '@jackofsome/e2e';

test('a finger takes hold of the corner that it is on, also of a box as low as a line of text', async ({ page, site, hasTouch }) => {
  test.skip(!hasTouch, 'Only for a finger a corner is larger than it looks');
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [100, 100], [180, 107]);

  // Pixel by pixel: how much of the screen is for each corner, and for which one the middle of the dot is that shows it.
  const corners = await page.getByRole('application', { name: 'Box' }).evaluate((box) => {
    const { left, top, right, bottom } = box.getBoundingClientRect();
    const all = [...box.querySelectorAll('[data-corner]')];
    const places = all.map((): { x: Set<number>; y: Set<number> } => ({ x: new Set(), y: new Set() }));
    for (let y = Math.round(top) - 40; y < bottom + 40; y++) {
      for (let x = Math.round(left) - 40; x < right + 40; x++) {
        const place = places[all.indexOf(document.elementFromPoint(x, y)!)];
        place?.x.add(x);
        place?.y.add(y);
      }
    }
    return all.map((corner, index) => {
      const dot = corner.getBoundingClientRect();
      return {
        isIts: document.elementFromPoint(dot.x + dot.width / 2, dot.y + dot.height / 2) === corner,
        isLarge: places[index]!.x.size >= 24 && places[index]!.y.size >= 24,
      };
    });
  });
  expect(corners).toEqual(Array(4).fill({ isIts: true, isLarge: true }));
});
