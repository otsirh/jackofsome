import { expect, test, type Page } from '@jackofsome/e2e';

const status = (page: Page) => page.getByRole('status').filter({ hasText: /\w/ });
const COUNT = 400_000;

/**
 * Opens two large files, which are made in the page. Says when it stood still until they were compared, and for how long: each time
 * as milliseconds since the files were given, and milliseconds without an answer.
 */
const openLarge = (page: Page, line: string, between: string, changes: [number, string][]) => page.evaluate(async ({ count, line, between, changes }) => {
  const lines = Array.from({ length: count }, (_, at) => line.replaceAll('#', String(at)));
  const now = [...lines];
  for (const [at, line] of changes) now[at] = line;
  await new Promise((rested) => setTimeout(rested, 500));
  for (const [place, text] of [lines, now].entries()) {
    const data = new DataTransfer();
    data.items.add(new File([text.join(between)], `${place}.log`));
    const input = document.querySelectorAll<HTMLInputElement>('input[type=file]')[place]!;
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const began = performance.now();
  const holds: [number, number][] = [];
  const turn = async () => {
    const before = performance.now();
    await new Promise((next) => setTimeout(next, 10));
    const took = performance.now() - before;
    if (took > 100) holds.push([Math.round(before - began), Math.round(took)]);
  };
  while (!document.querySelector('table tr')) await turn();
  for (let more = 0; more < 20; more++) await turn();
  return holds;
}, { count: COUNT, line, between, changes });

const expectShort = (holds: [number, number][], most: number) =>
  expect(Math.max(0, ...holds.map(([, took]) => took)), JSON.stringify(holds)).toBeLessThan(most);

test('two texts of 30 MB do not hold the page, and all of them is compared', async ({ page, site }) => {
  await site.open('/diff');
  const changes: [number, string][] = [[3, 'another beginning'], [250_000, 'something else'], [COUNT - 2, 'another end']];
  expectShort(await openLarge(page, '2027-01-02T12:30:07 worker # took job # and was done after 31 ms', '\n', changes), 1000);
  await expect(status(page).last()).toContainText('3 added');
  await expect(status(page).last()).toContainText('3 removed');
  const table = page.getByRole('table');
  for (const text of ['another beginning', 'something else', 'another end', '250001', String(COUNT - 1)]) await expect(table).toContainText(text);
  await expect(page.getByText('This text is too large to edit here')).toHaveCount(2);
  for (const box of await page.getByRole('textbox').all()) expect((await box.inputValue()).length).toBeLessThanOrEqual(100_000);
  // What is folded is in the text and nowhere else, and comes when it is asked for.
  await table.getByRole('button').first().click();
  await expect(table).toContainText('took job 1000 ');
});

test('two JSONs of 30 MB, each on one line, are compared and do not close the tab', async ({ page, site }) => {
  await site.open('/diff');
  const item = '{"id":#,"name":"Иван Петров","took":12,"done":true,"tags":["a","b"]},';
  expectShort(await openLarge(page, item, '', [[200_000, item.replace('#', '200000').replace('Иван Петров', 'Мария Петрова')]]), 2500);
  const table = page.getByRole('table');
  await expect(table.locator('ins')).toHaveText(['Мария', 'Петрова']);
  await expect(table.locator('del')).toHaveText(['Иван', 'Петров']);
  expect((await table.textContent())!.length).toBeLessThan(5000);
});
