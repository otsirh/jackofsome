import { expect, pdf, png, test, type Page } from '@jackofsome/e2e';

const KEY = 'jackofsome:pdf-sign:signature';
/** What a browser keeps when it remembers a signature of this colour. */
const keptIn = (color: string) => JSON.stringify({
  src: `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, color).bytes).toString('base64')}`, width: 300, height: 100,
});
const [BLUE, BLACK] = [keptIn('#1c3296'), keptIn('#111418')];

const contract = () => pdf('contract.pdf', ['Contract']);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your signature' });
const remember = (page: Page) => dialog(page).getByRole('checkbox', { name: 'Remember my signature' });
const signatures = (page: Page) => page.getByRole('application', { name: 'Signature', exact: true });
const pictures = (page: Page) => signatures(page).locator('img').evaluateAll((all) => all.map((image) => image.getAttribute('src')));
const kept = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** Another tab, and how a signature is remembered in it, or forgotten. */
async function openTab(page: Page) {
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  return (signature: string | null) => tab.evaluate(([key, text]) => {
    if (text) localStorage.setItem(key!, text);
    else localStorage.removeItem(key!);
  }, [KEY, signature]);
}

test('a signature is forgotten as soon as the tick is taken away, and not only when another one is placed', async ({ page, site }) => {
  await site.open('/pdf-sign', { storage: { [KEY]: BLUE } });
  await site.drop(await contract());
  await button(page, 'Change signature').click();
  await remember(page).uncheck();
  await expect(dialog(page).getByRole('status')).toHaveText('The signature saved in this browser was deleted.');
  expect(await kept(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();

  // The next one who comes to this computer is asked for a signature, and for a new one only.
  await page.reload();
  await site.drop(await contract());
  await button(page, 'Signature').click();
  await expect(remember(page)).not.toBeChecked();
});

test('a signature that is remembered in another tab is there in this one, and so is the one that takes its place', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await expect(button(page, 'Signature')).toBeVisible();
  const rememberElsewhere = await openTab(page);
  await rememberElsewhere(BLUE);
  await expect(button(page, 'Change signature')).toBeVisible();
  await button(page, 'Signature').click();
  await expect(signatures(page)).toHaveCount(1);
  await rememberElsewhere(BLACK);
  await expect(async () => {
    await button(page, 'Signature').click();
    expect((await pictures(page)).at(-1)).toBe(JSON.parse(BLACK).src);
  }).toPass();
  expect((await pictures(page))[0]).toBe(JSON.parse(BLUE).src);
});

test('a signature that another tab remembers while the file is still opening here is not missed', async ({ page, site }) => {
  // The moment between the first look at the storage and the beginning of listening to it.
  await page.addInitScript(([key, kept]) => {
    const listen = window.addEventListener.bind(window);
    window.addEventListener = (type: string, act: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'storage') localStorage.setItem(key!, kept!);
      listen(type, act, options);
    };
  }, [KEY, BLUE]);
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await expect(button(page, 'Change signature')).toBeVisible();
});

test('a dialog that was open before neither brings back nor deletes what another tab has done', async ({ page, site }) => {
  await site.open('/pdf-sign', { storage: { [KEY]: BLUE } });
  await site.drop(await contract());
  const rememberElsewhere = await openTab(page);
  const draw = () => site.drag(dialog(page).locator('canvas'), [40, 120], [240, 60]);

  await button(page, 'Change signature').click();
  await expect(remember(page)).toBeChecked();
  await rememberElsewhere(null);
  await expect(remember(page)).not.toBeChecked();
  await expect(dialog(page).getByRole('status')).toHaveText('The signature saved in this browser was deleted.');
  await draw();
  await button(page, 'Place signature').click();
  await expect(signatures(page)).toHaveCount(1);
  expect(await kept(page), 'After it was forgotten elsewhere').toBeNull();

  await button(page, 'Change signature').click();
  await rememberElsewhere(BLACK);
  await draw();
  await button(page, 'Place signature').click();
  await expect(signatures(page)).toHaveCount(2);
  expect(await kept(page), 'After another was remembered elsewhere').toBe(BLACK);
});
