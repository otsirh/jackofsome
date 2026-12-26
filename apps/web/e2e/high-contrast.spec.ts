import { expect, test } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

test('each tool has its picture, and the box shows that it would take a file, also in high contrast', async ({ page, site, looks }) => {
  // For a link that was visited Firefox does not leave a color alone, whatever the styles say.
  await site.open('/annotate');
  await site.open('/');
  const box = page.locator('.dropzone');
  const edge = () => box.evaluate((element) => getComputedStyle(element).borderTopColor);
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    const picture = await looks.screen(page.getByRole('link', { name: /^Mark up an image/ }).locator('svg'));
    expect(picture).not.toLookLike(picture.at(picture.width / 2, 2), { within: 60 });

    const before = await edge();
    const drag = (type: string) => box.evaluate((element, type) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([''], 'contract.pdf'));
      element.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, type);
    await drag('dragenter');
    await drag('dragover');
    await expect(box).toHaveClass(/dropzone-over/);
    expect(await edge()).not.toBe(before);
    await drag('dragleave');
    await expect(box).not.toHaveClass(/dropzone-over/);
  }
});
