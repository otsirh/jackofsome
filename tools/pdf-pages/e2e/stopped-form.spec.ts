import { expect, sumForm, test, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('whoever takes a page with a part of a sum out of a form is told where it does not add up any more', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(sumForm('budget.pdf'));
  const notice = page.getByText('the form no longer does everything by itself');
  await site.download(button(page, 'Download PDF'));
  await expect(button(page, 'Download PDF')).toBeEnabled();
  await expect(notice).toBeHidden();

  await button(page, 'Delete: Page 2').click();
  await site.download(button(page, 'Download PDF'));
  await expect(notice).toHaveText('On page 1 the form no longer does everything by itself, such as working out a total. '
    + 'If you change something there, also correct whatever depends on it by hand.');
  await expect(notice).toBeInViewport({ ratio: 1 });

  // With other pages on the screen the number would not be right.
  await button(page, 'Undo').click();
  await expect(button(page, 'Delete: Page 2')).toBeVisible();
  await expect(notice).toBeHidden();
});
