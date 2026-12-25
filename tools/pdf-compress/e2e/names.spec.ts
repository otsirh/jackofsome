import { expect, grain, jpeg, pdf, test } from '@jackofsome/e2e';

// What else goes out of a name is in `tools/pdf-pages/e2e/names.spec.ts`, and all of it in `packages/kit/test/files.test.ts`.
test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"60","unit":"kb"}' } });
  await site.drop(await pdf(`${'д'.repeat(251)}.pdf`, [{
    draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(jpeg('scan.jpg', 240, 240, grain).bytes), { x: 50, y: 400, width: 400, height: 400 }),
  }]));
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(110)}-small.pdf`);
});
