import { ageBrowser, expect, pdf, png, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });

interface Tool {
  file: TestFile;
  /** One step of work, somewhere else the second time. */
  work: (page: Page, site: Site, time: number) => Promise<void>;
  download: string;
  question: string;
}

const contract = await pdf('contract.pdf', ['Contract']);

const TOOLS: Record<string, Tool> = {
  annotate: {
    file: png('shot.png', WIDTH, 400),
    work: async (page, site, time) => {
      await button(page, 'Box').click();
      await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 50 + time * 150], [300, 150 + time * 150], WIDTH);
    },
    download: 'Download',
    question: 'You have changes you have not copied or downloaded. Discard them?',
  },
  'pdf-pages': {
    file: contract,
    work: (page) => button(page, 'Rotate: Page 1').click(),
    download: 'Download PDF',
    question: 'Your pages have not been downloaded. Discard them?',
  },
  'pdf-redact': {
    file: contract,
    work: (page, site, time) => site.drag(paper(page), [100, 300 + time * 100], [300, 350 + time * 100], WIDTH),
    download: 'Download PDF',
    question: 'You have boxes you have not downloaded. Discard them?',
  },
  'pdf-sign': {
    file: contract,
    work: async (page, site, time) => {
      await button(page, 'Check').click();
      await site.clickAt(paper(page).locator('[data-tool]'), [100, 300 + time * 100], WIDTH);
    },
    download: 'Download PDF',
    question: 'You have changes you have not downloaded. Discard them?',
  },
};

for (const [tool, { file, work, download, question }] of Object.entries(TOOLS)) {
  test(`${tool} asks before work is lost that is in no file, and only then`, async ({ page, site }) => {
    const asked: string[] = [];
    page.on('dialog', (dialog) => {
      asked.push(dialog.type() === 'beforeunload' ? 'the browser asks' : dialog.message());
      return dialog.dismiss();
    });
    const open = async () => {
      await site.open(`/${tool}`);
      await site.drop(file);
      await expect(button(page, 'Undo')).toBeDisabled();
    };
    const leave = () => page.getByRole('link', { name: 'jackofsome' }).click();
    const expectAsked = async (toLeave: () => Promise<unknown>, by: string) => {
      asked.length = 0;
      await toLeave();
      await expect.poll(() => asked).toEqual([by]);
    };
    const expectToLeave = async () => {
      asked.length = 0;
      await leave();
      await expect(page).toHaveURL('/');
      expect(asked).toEqual([]);
    };
    await open();
    await expectToLeave();

    // All of it is undone, and redo would bring it back.
    await open();
    for (const time of [0, 1]) await work(page, site, time);
    await button(page, 'Undo').click({ clickCount: 2 });
    await expect(button(page, 'Undo')).toBeDisabled();
    await expectAsked(leave, question);
    await expectAsked(() => page.close({ runBeforeUnload: true }), 'the browser asks');
    // A phone has no room for this button in some of the tools, and pdf-pages adds files instead.
    for (const another of await page.getByRole('button', { name: /^Another (file|image)$/ }).all()) await expectAsked(() => another.click(), question);

    // With one step less than the file has, it would be a different file.
    await button(page, 'Redo').click({ clickCount: 2 });
    await site.download(button(page, download));
    await button(page, 'Undo').click();
    await expectAsked(leave, question);
    // With none there is nothing on the page, and what redo brings back is in the file.
    await button(page, 'Undo').click();
    await expectToLeave();
  });
}

test('an old browser asks as well before the tab is closed', async ({ page, site }) => {
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    return dialog.dismiss();
  });
  await ageBrowser(page);
  const { file, work } = TOOLS.annotate!;
  await site.open('/annotate');
  await site.drop(file);
  await work(page, site, 0);
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(['beforeunload']);
});
