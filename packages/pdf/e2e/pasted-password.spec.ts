import { expect, png, rawPages, rawPdf, test } from '@jackofsome/e2e';

const locked = rawPdf('contract.pdf', rawPages(['Contract']), { lock: { revision: 4, user: 'secret' } });

for (const tool of ['pdf-compress', 'pdf-pages', 'pdf-redact', 'pdf-sign']) {
  test(`${tool}: a picture pasted where the password goes does not take the place of the locked file`, async ({ page, site }) => {
    // The other two ask for a password without writing it down as an error.
    if (tool === 'pdf-redact' || tool === 'pdf-sign') site.expectError(/^console\.error: Error: password/);
    await site.open(`/${tool}`);
    await site.drop(locked);
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toBeFocused();
    await site.paste(png('image.png', 40, 30), { target: password, ignored: true });

    await password.fill('secret');
    await password.press('Enter');
    await expect(page.getByRole('button', { name: /^Download/ }).or(page.getByText('1 page', { exact: true })).first()).toBeVisible();
  });
}
