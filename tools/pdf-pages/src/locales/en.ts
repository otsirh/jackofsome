const texts = {

  dropTitle: 'Drop PDF files and photos here',
  choose: 'Choose files',
  local: 'The files stay in your browser. They are never uploaded.',
  opening: 'Opening…',
  failures: {
    word: 'This is a Word file. Save it as a PDF and add it again.',
    xfa: 'Only Adobe Reader can open this form. Print it to PDF from there and add the new file.',
    invalid: 'It cannot be opened as a PDF. It may be damaged or a different kind of file.',
    image: 'This browser cannot open that image. Try a JPG or PNG.',
  },
  add: 'Add files',
  selectAll: 'Select all',
  selectNone: 'Clear selection',
  selected: (count: number) => `Selected: ${count}`,
  rotate: 'Rotate',
  remove: 'Delete',
  keep: 'Keep only selected',
  undo: 'Undo',
  redo: 'Redo',
  download: 'Download PDF',
  saving: 'Saving…',
  hint: 'Drag pages to reorder them. On a phone, press and hold, then drag.',
  empty: 'No pages left.',
  page: (number: number) => `Page ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Move earlier',
  later: 'Move later',
  dragging: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  digitallySigned: 'One of the files has a digital signature. It stays visible in the new file but is no longer valid.',
  unlocked: 'The downloaded file will not have a password. Be careful who you send it to.',
  saveFailed: 'The file could not be saved. Your pages are still here.',
  sourceFailed: (name: string) => `${name} is damaged and cannot be included. Remove its pages and try again.`,
  unsaved: 'Your pages have not been downloaded. Discard them?',
};

export type Texts = typeof texts;
export default texts;
