import { expect, png, test } from '@jackofsome/e2e';

// The site is written so that no translation tears it: see `translated.spec.ts`. But nobody knows all that a browser or an
// extension may do to a page, and this is about what happens then.

const MOVED = /^console\.error: A translation has moved a part of the page: /;

test('a translation that leaves out a part of the page does not take the work away', async ({ twins, site }) => {
  await twins.open('/resize');
  await twins.both(({ site }) => site.drop(png('zebra.png', 600, 400)));
  await twins.expectSame('600 × 400');
  // The arrow between the size before and the size after. Safari leaves out what has no text and stands between two.
  await twins.translated.page.locator('.files-total svg').evaluate((arrow) => arrow.remove());
  site.expectError(MOVED);
  await twins.both(({ page, say }) => page.getByRole('textbox', { name: say('Longest side up to') }).fill('1 5'));
  await expect(twins.translated.page.locator('.files-total')).toHaveText('');
  await twins.both(({ page, say }) => page.getByRole('textbox', { name: say('Longest side up to') }).fill('150'));
  await twins.expectSame('150 × 100');
});

test('a program that translates even what is not to be translated does not take the work away', async ({ page, site }) => {
  await site.open('/json');
  const [text, excerpt] = [page.getByRole('textbox', { name: 'JSON' }), page.locator('main pre')];
  await text.fill('{"name": Мария}');
  await expect(excerpt).toHaveText('{"name": Мария}');
  await excerpt.evaluate((line) => {
    for (const child of [...line.childNodes]) if (child instanceof Text) child.replaceWith(new Text(child.data));
  });
  site.expectError(MOVED);
  await text.fill('Мария');
  await expect(page.getByText('Line 1, column 1')).toBeVisible();
  await text.fill('["Мария"]');
  await expect(page.getByText('Valid JSON')).toBeVisible();
});

test('what a translation has moved is found, and on any other page it is a mistake', async ({ page, site }) => {
  await site.open('/');
  /** Puts something before the second of three parts and takes that away, after it has been left out or moved. */
  const change = (how: 'left out' | 'wrapped') => page.evaluate((how) => {
    const [list, first, second, third, around] = ['ul', 'li', 'li', 'li', how === 'wrapped' ? 'font' : 'p'].map((name) => document.createElement(name)) as
      [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    document.body.append(list);
    list.append(first, second, third);
    second.replaceWith(...(how === 'wrapped' ? [around] : []));
    around.append(second);
    const news = [() => list.insertBefore(document.createElement('b'), second), () => list.removeChild(second)].map((act) => {
      try {
        return act().nodeName;
      } catch (error) {
        return (error as Error).name;
      }
    });
    const left = [...list.children].map(({ nodeName, children }) => `${nodeName}${children.length || ''}`);
    list.remove();
    return [...news, ...left].join(' ');
  }, how);

  expect(await change('left out')).toBe('NotFoundError NotFoundError LI LI');
  site.expectError(MOVED);
  expect(await change('wrapped')).toBe('B LI LI B FONT LI');
  // From now on the page counts as translated.
  expect(await change('left out')).toBe('B LI LI LI B');
});

test('that Firefox has translated the page is remembered when the site changes its own language', async ({ page, site }) => {
  await site.open('/');
  const takeLost = () => page.evaluate(() => {
    try {
      return document.body.removeChild(document.createElement('p')).nodeName;
    } catch (error) {
      return (error as Error).name;
    }
  });
  await site.chooseLanguage('de');
  expect(await takeLost()).toBe('NotFoundError');
  await page.evaluate(() => { document.documentElement.lang = 'sv'; });
  await site.chooseLanguage('fr');
  site.expectError(MOVED);
  expect(await takeLost()).toBe('P');
});
