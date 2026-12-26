import { expect, pdf, png, test } from '@jackofsome/e2e';

test('what the keyboard is on in a long list is never under the toolbar, which stays at the top', async ({ page, site }) => {
  const names = Array.from({ length: 12 }, (_, index) => String(index + 1));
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
    await site.tabTo(remove.last());
    const covered = [];
    for (let at = names.length - 1; at >= 0; at--) {
      await site.tabTo(remove.nth(at));
      const isSeen = await remove.nth(at).evaluate((button) => {
        const { x, y, width } = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(x + width / 2, y + 1));
      });
      if (!isSeen) covered.push(names[at]);
    }
    expect(covered, tool).toEqual([]);
  }
});
