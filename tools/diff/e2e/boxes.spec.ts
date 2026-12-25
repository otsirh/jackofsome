import { expect, test, textFile, textOf, type Page, type TestFile } from '@jackofsome/e2e';

const first = textFile('rent v1.txt', 'Rent: 500');
const second = textFile('rent v2.txt', 'Rent: 550');
const third = textFile('rent v3.txt', 'Rent: 600');

const older = (page: Page) => page.getByRole('textbox').nth(0);
const newer = (page: Page) => page.getByRole('textbox').nth(1);

/** Drops a file at a place in the window, whatever is there. */
const dropAt = (page: Page, { name, bytes }: TestFile, [x, y]: [number, number]) =>
  page.locator('html').drop({ files: { name, mimeType: 'text/plain', buffer: Buffer.from(bytes) } }, { position: { x, y } });

test('a file goes into the box in the same half of the page', async ({ page, site }) => {
  const { width, height } = page.viewportSize()!;
  for (const lang of ['en', 'ar'] as const) {
    // On a narrow page one box is above the other. On a wide one they are side by side, the older one first, which in Arabic is on the right.
    const [byOlder, byNewer]: [number, number][] = width < 760 ? [[5, 40], [5, height - 5]]
      : lang === 'ar' ? [[width - 5, height - 5], [5, height - 5]]
      : [[5, height - 5], [width - 5, height - 5]];
    await site.open('/diff', { lang });
    await dropAt(page, second, byNewer!);
    await expect(newer(page), lang).toHaveValue(textOf(second));
    await expect(older(page), lang).toHaveValue('');

    await site.open('/diff', { lang });
    await dropAt(page, first, byOlder!);
    await expect(older(page), lang).toHaveValue(textOf(first));
    await expect(newer(page), lang).toHaveValue('');
  }
});

test('from beside the boxes only an empty one is filled', async ({ page, site }) => {
  await site.open('/diff');
  await older(page).fill('Written by hand');
  // On the side of the box that is taken. There is room for one of the two.
  const hint = page.getByText('Put text on both sides to see the differences.');
  await site.drop([second, third], hint);
  await expect(newer(page)).toHaveValue(textOf(second));
  await expect(older(page)).toHaveValue('Written by hand');
  await expect(page.getByRole('alert')).toHaveText('Only one file at a time can be opened here. Everything but rent v2.txt was left out.');

  await site.drop(third, page.getByRole('table'));
  await site.paste(third, { ignored: true });
  await site.paste(third, { target: older(page), ignored: true });
  await expect(older(page)).toHaveValue('Written by hand');
  await expect(newer(page)).toHaveValue(textOf(second));
  // On a box it is meant for that box.
  await site.drop(third, older(page));
  await expect(older(page)).toHaveValue(textOf(third));
});

test('two files given together are compared, the older one first, and of three it is said which two', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop([second, first], newer(page));
  await expect(older(page)).toHaveValue(textOf(first));
  await expect(newer(page)).toHaveValue(textOf(second));
  await expect(page.getByRole('alert')).toHaveCount(0);

  await site.open('/diff');
  await site.paste([third, first, second]);
  await expect(older(page)).toHaveValue(textOf(first));
  await expect(newer(page)).toHaveValue(textOf(third));
  await expect(page.getByRole('alert')).toHaveText('Only two files at a time can be opened here. Everything but rent v3.txt and rent v1.txt was left out.');
});
