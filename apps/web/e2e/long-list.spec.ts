import { expect, pdf, png, test, type Locator, type Site } from '@jackofsome/e2e';

const names = Array.from({ length: 12 }, (_, index) => String(index + 1));

/** From the last of these back to the first one. The keyboard is on each of them in turn, and whoever uses it has to see where it is. */
async function expectSeenOnTheWayUp(site: Site, tool: string, stops: Locator): Promise<void> {
  await site.tabTo(stops.last());
  for (let at = (await stops.count()) - 1; at >= 0; at--) {
    await site.tabTo(stops.nth(at));
    await expect.poll(() => stops.nth(at).evaluate((stop) => {
      const { x, y, width } = stop.getBoundingClientRect();
      return stop.contains(document.elementFromPoint(x + width / 2, y + 1));
    }), `${tool}: ${at + 1}`).toBe(true);
  }
}

test('what the keyboard is on in a long list is never under the toolbar, which stays at the top', async ({ page, site }) => {
  const lists = {
    resize: names.map((name) => png(`${name}.png`, 60, 40)),
    'pdf-compress': await Promise.all(names.map((name) => pdf(`${name}.pdf`, ['Text']))),
  };
  for (const [tool, files] of Object.entries(lists)) {
    await site.open(`/${tool}`);
    await site.drop(files);
    const remove = page.getByRole('button', { name: /^Remove: / });
    await expect(remove).toHaveCount(names.length);
    // Until all of them are done, the rows still change their height.
    await expect(page.getByRole('listitem').getByRole('status')).toHaveCount(0);
    await expectSeenOnTheWayUp(site, tool, remove);
  }
});

test.describe('nor is it in a long document', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('among its pages', async ({ page, site }) => {
    await site.open('/pdf-pages');
    await site.drop(await pdf('contract.pdf', names));
    const remove = page.getByRole('button', { name: /^Delete: Page / });
    await expect(remove).toHaveCount(names.length);
    await expectSeenOnTheWayUp(site, 'pdf-pages', remove);
  });

  test('among the fields of a form', async ({ page, site }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('form.pdf', [1, 2].map((number) => ({
      text: `Page ${number}`,
      draw: (paper, { doc, font }) => {
        for (const name of names) doc.getForm().createTextField(`${number}.${name}`).addToPage(paper, { x: 100, y: 742 - Number(name) * 55, width: 300, height: 20, font });
      },
    }))));
    const fields = page.getByRole('textbox');
    await expect(fields).toHaveCount(2 * names.length);
    await expectSeenOnTheWayUp(site, 'pdf-sign', fields);
    // Most people click into a field and go on from there. Of a text box the browser does not say what has led to it.
    await fields.last().click();
    await expectSeenOnTheWayUp(site, 'pdf-sign, after a click', fields);
  });
});
