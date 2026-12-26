import { expect, pdf, test } from '@jackofsome/e2e';

test('a browser does not learn what the fields of a form are for, and is to keep nothing of what is in them', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', [{
    text: 'Contract',
    draw: (sheet, { doc }) => {
      const form = doc.getForm();
      form.createTextField('Street address').addToPage(sheet, { x: 60, y: 650, width: 200, height: 20 });
      const notes = form.createTextField('Notes');
      notes.enableMultiline();
      notes.addToPage(sheet, { x: 60, y: 550, width: 200, height: 60 });
      const country = form.createDropdown('Country');
      country.setOptions(['Bulgaria', 'France']);
      country.addToPage(sheet, { x: 60, y: 500, width: 200, height: 20 });
      const languages = form.createOptionList('Languages');
      languages.setOptions(['Bulgarian', 'French']);
      languages.enableMultiselect();
      languages.addToPage(sheet, { x: 60, y: 420, width: 200, height: 60 });
    },
  }]));

  for (const [role, name] of [['textbox', 'Street address'], ['textbox', 'Notes'], ['combobox', 'Country'], ['listbox', 'Languages']] as const) {
    // A screen reader has the name from the title.
    const field = page.getByRole(role, { name, exact: true });
    await expect(field).toHaveAttribute('title', name);
    // Browsers look for an address or a card in this one, and then offer to keep it, whatever `autocomplete` says.
    await expect(field).not.toHaveAttribute('aria-label');
    // Without this a longer text stays on the disk all the same, in the file with which a browser brings its tabs back.
    await expect(field).toHaveAttribute('autocomplete', 'off');
  }
});
