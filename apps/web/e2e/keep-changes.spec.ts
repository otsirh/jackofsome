import { expect, test, textFile } from '@jackofsome/e2e';

test('what is written just when something else arrives is not lost', async ({ page, site }) => {
  await site.open('/diff');
  const [left, right] = [page.getByRole('textbox').first(), page.getByRole('textbox').last()];
  await right.focus();
  // The page asks for the file and is busy with other things. When it goes on, the file has been read, and right behind
  // it comes a letter. No key is heard of before it, as when an input method puts in the word that was chosen.
  await page.evaluate(() => {
    const beBusy = () => {
      for (const end = performance.now() + 800; performance.now() < end; );
    };
    addEventListener('change', beBusy, { once: true });
  });
  const given = site.give(textFile('old.txt', 'Old'), page.locator('section').first());
  await page.keyboard.type('ж', { delay: 400 });
  await given;
  await expect(left).toHaveValue('Old');
  await expect(right).toHaveValue('ж');
});

test('what is chosen from a list just when something else arrives is not lost', async ({ page, site }) => {
  await site.open('/diff');
  // No test can open the list and choose in it as a person does. So this one does by hand what happened in Safari
  // between the two events of a choice: the page was drawn anew, with the language that React knew.
  await page.evaluate(() => {
    const drawAnew = (event: Event) => { (event.target as HTMLSelectElement).value = 'en'; };
    addEventListener('input', drawAnew, { capture: true, once: true });
  });
  await site.chooseLanguage('de');
});
