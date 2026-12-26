import { expect, test, type Page } from '@jackofsome/e2e';
import { findMisfits } from '../src/fitting.ts';

test.use({ viewport: { width: 320, height: 568 } });
test.beforeEach(({ site }) => site.open('/'));

/** Puts something of a known size in place of the home page. */
const show = (page: Page, html: string) => page.evaluate((html) => void (document.querySelector('main')!.innerHTML = html), html);
const isAsItIs = (misfit: string) => !misfit.startsWith('with the text ');

test('what does not fit is named', async ({ page }) => {
  for (const [html, ...misfits] of [
    ['<div style="width: 100px"><button style="width: 120px">Open</button></div>', '<button> Open sticks out of <div> Open by 20'],
    ['<div style="width: 60px; white-space: nowrap">More than</div>', '"than" sticks out of <div> More than by'],
    ['<div style="position: absolute; left: -12px">Hello</div>', '"Hello" sticks out of the window by 12'],
    ['<div title="A box" style="width: 100px; overflow: auto"><p style="width: 150px; height: 9px"></p></div>', '<div> A box is wider inside than outside by 50'],
    ['<button style="width: 80px; height: 24px; line-height: 24px; overflow: hidden">Once again</button>', '"again" is cut off by <button> Once again'],
    ['<p style="margin: 0">Above</p><div style="margin-top: -20px"><button>Below</button></div>', '<button> Below and "Above" lie on each other'],
    ['<p style="width: 40px">Information</p>', '"Information" is broken in two'],
    ['<label><input type="checkbox" style="width: 13px; height: 18px">Remember my name</label>', '<input> Remember my name is squeezed'],
    ['<div style="display: flex; flex-wrap: wrap; width: 120px"><button style="width: 60px">Add</button><div class="group" style="display: contents"><button title="Undo" style="width: 40px"></button><button title="Redo" style="width: 40px"></button></div></div>',
      '<button> Redo is not in the row of what it belongs to'],
  ] as const) {
    await show(page, html);
    expect((await findMisfits(page)).filter(isAsItIs), html).toEqual(misfits.map((misfit) => expect.stringContaining(misfit)));
  }
  await show(page, '<p style="position: absolute; left: 0; width: 400px; height: 9px"></p>');
  expect((await findMisfits(page)).filter(isAsItIs)).toEqual(['the page is wider inside than outside by 80']);
});

test('what fits only as long as the text is as it is, is named as well', async ({ page }) => {
  await show(page, '<div style="width: 100px; font-size: 16px; white-space: nowrap">Just enough</div>');
  expect(await findMisfits(page)).toEqual([
    expect.stringMatching(/^with the text spread out, "enough" sticks out of <div> Just enough by \d+$/),
  ]);
});

test('what may be wider than the screen is left alone, and so is all that has room', async ({ page }) => {
  for (const html of [
    '<div class="viewer" style="overflow: auto"><img alt="" style="width: 900px; height: 9px"></div>',
    '<pre style="overflow: auto">A line of a program that is much longer than a small screen is wide</pre>',
    '<p style="width: 100px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">A name that is cut short on purpose.pdf</p>',
    '<p class="said">Only a screen reader says this, and nobody sees it</p>',
    '<p style="width: 40px">情報を消去する</p>',
    '<div class="group" style="display: flex; flex-wrap: wrap; width: 90px"><button style="width: 40px"></button><button style="width: 40px"></button><button style="width: 40px"></button></div>',
    '<div style="display: flex; flex-wrap: wrap; width: 110px"><button style="width: 40px"></button><div class="group" style="display: contents"><button style="width: 60px"></button><div class="group"><button style="width: 40px"></button></div></div></div>',
  ]) {
    await show(page, html);
    expect((await findMisfits(page)).filter(isAsItIs), html).toEqual([]);
  }
});

test('afterwards the page looks as it did before', async ({ page }) => {
  const looks = () => page.evaluate(() => [...document.querySelectorAll('*')].map((element) => {
    const { font, letterSpacing, wordSpacing, margin } = getComputedStyle(element);
    return [font, letterSpacing, wordSpacing, margin].join('; ');
  }));
  const before = await looks();
  await findMisfits(page);
  expect(await looks()).toEqual(before);
});
