import { expect, rawPdf, readPdf, test, type Locator } from '@jackofsome/e2e';
import { expectSameLines } from './lines.ts';

const [MENU, TAKES_OTHERS] = [1 << 17, 1 << 18];

/** A form with two lists of towns. Each of them holds one that it does not offer, and only into the first others can be written. */
const form = () => {
  const list = (name: string, bottom: number, flags: number) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [60 ${bottom} 220 ${bottom + 20}] /FT /Ch /T (${name}) /Ff ${flags} /Opt [[(1) (Sofia)] [(2) (Varna)]] /V (Burgas) >>`;
  return rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] /DA (/Helv 12 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [4 0 R 5 0 R] >>',
    4: list('From', 150, MENU | TAKES_OTHERS),
    5: list('To', 100, MENU),
  });
};

test('a list shows what it does not offer, and if the form lets it, something else can be written there', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(form());
  const [written, offered, other] = [page.getByRole('textbox', { name: 'From' }), page.getByRole('combobox', { name: 'From' }), page.getByRole('combobox', { name: 'To' })];
  await expect(written).toHaveValue('Burgas');
  await expect(offered).toHaveValue('Burgas');
  await expect(other).toHaveValue('Burgas');
  await expect(other.getByRole('option')).toHaveText(['', 'Burgas', 'Sofia', 'Varna']);
  // axe cannot tell what is behind letters with a picture beside them, or in a box that something else lies over. It is a light blue.
  await site.expectAccessible({ except: '[data-field]' });

  // It has the arrow of any other list, and no more than that is in the way of whoever clicks into the text.
  const arrowOf = async (list: Locator) => {
    const look = await looks.screen(list);
    return look.part({ x: look.width - 20, y: 0, width: 20, height: look.height }).find('#000000', 60);
  };
  expect(await arrowOf(offered)).toBeNear((await arrowOf(other))!, 2);
  const box = (await written.boundingBox())!;
  const hit = (left: number) => page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.tagName, [left, box.y + box.height / 2]);
  expect([await hit(box.x + 5), await hit(box.x + box.width / 2), await hit(box.x + box.width - 8)]).toEqual(['INPUT', 'INPUT', 'SELECT']);

  await offered.selectOption({ label: 'Varna' });
  await expect(written).toHaveValue('Varna');
  await written.fill('Veliko Tarnovo');
  await expect(offered).toHaveValue('Veliko Tarnovo');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(written).toHaveValue('Varna');
  await undo.click();
  await expect(written).toHaveValue('Burgas');
  // For what the form keeps an option under the file will show its name, and so does the screen. That is no step of its own.
  await written.fill('2');
  await other.focus();
  await expect(written).toHaveValue('Varna');
  await undo.click();
  await expect(written).toHaveValue('Burgas');

  await written.fill('Търново');
  await other.selectOption({ label: 'Sofia' });
  const saved = await expectSameLines({ page, site, looks }, [{ name: 'From', box: { x: 61, y: 31, width: 130, height: 18 } }]);
  const { pages } = await readPdf(saved);
  expect(pages[0]!.annotations.map(({ field, value }) => [field, value])).toEqual([['From', ['Търново']], ['To', ['1']]]);
});
