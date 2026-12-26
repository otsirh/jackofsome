import { expect, rawPages, rawPdf, test } from '@jackofsome/e2e';

test('while a very long file is made smaller, the page never stands still for long', async ({ page, site }) => {
  // About as many objects as there are in a report of two thousand pages that a screen reader can read.
  const parts = Array.from({ length: 80_000 }, (_, index) => 6 + index);
  const original = rawPdf('long.pdf', {
    ...rawPages(['Annual report']),
    1: `<< /Type /Catalog /Pages 2 0 R /StructTreeRoot << /Type /StructTreeRoot /K [${parts.map((part) => `${part} 0 R`).join(' ')}] >> >>`,
    ...Object.fromEntries(parts.map((part) => [part, `<< /Type /StructElem /S /P /P 1 0 R /Pg 4 0 R /K ${part} >>`])),
  });
  expect(original.bytes.length).toBeGreaterThan(5_000_000);

  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"2","unit":"mb"}' } });
  // Something that wants its turn all the time, as a click does, or a frame of the screen.
  await page.evaluate(() => {
    const { port1, port2 } = new MessageChannel();
    let last = performance.now();
    let longest = 0;
    port1.onmessage = () => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      Object.assign(window, { longest });
      port2.postMessage(null);
    };
    port2.postMessage(null);
  });
  // From the disk, because to unpack what a test hands over itself takes the page a while too.
  await site.giveFromDisk(original);
  await expect(page.getByText('Nothing was lost: the file was only packed more tightly.')).toBeVisible();
  // It was four to seven seconds in one piece. In small steps it is a tenth of one, and on a busy computer several times as much.
  expect(await page.evaluate(() => (window as unknown as { longest: number }).longest)).toBeLessThan(1500);
  expect((await site.download(page.getByRole('button', { name: 'Download' }))).bytes.length).toBeLessThan(2_000_000);
});
