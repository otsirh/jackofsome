import { expect, pdf, test, textFile } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
const locked = await pdf('locked.pdf', ['Locked'], { password: 'secret' });
const broken = textFile('broken.pdf', 'x');
/** The only one with a second page. */
const wanted = await pdf('wanted.pdf', ['First', 'Second']);

test('of files that come one after another the last one opens, whatever becomes of those before it', async ({ page, site }) => {
  site.expectError(/Error: password/);
  const question = page.getByRole('dialog');
  for (const tool of ['pdf-redact', 'pdf-sign']) {
    await site.open(`/${tool}`);
    await site.drop(locked);
    await expect(question, tool).toBeVisible();

    const letGo: (() => Promise<void>)[] = [];
    for (const give of [
      // One that opens, one that asks for its password, and one that does not open.
      () => site.drop(contract, question),
      () => site.paste(locked),
      () => site.drop(broken),
      () => site.paste(wanted),
    ]) {
      letGo.push(await site.holdNextFile());
      await give();
    }
    const letLastGo = letGo.pop()!;
    for (const letNextGo of letGo) await letNextGo();
    await expect(page.getByText('Opening…'), tool).toBeVisible();

    await letLastGo();
    await expect(page.getByRole('region', { name: 'Page 2' }), tool).toBeVisible();
    // The others were here before it, and nothing has come of them. The one worker that is left reads the last file.
    await expect(question.or(page.getByRole('alert')), tool).toHaveCount(0);
    await expect.poll(() => page.workers().length, tool).toBe(1);
  }
});
