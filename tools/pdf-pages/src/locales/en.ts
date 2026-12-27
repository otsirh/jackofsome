const texts = {

  dropTitle: 'Drop PDF files and photos here',
  choose: 'Choose files',
  local: 'The files stay in your browser. They are never uploaded.',
  opening: 'Opening…',
  goOnWithout: (count: number): string => (count > 1 ? 'Go on without them' : 'Go on without it'),
  failures: {
    word: 'This is a Word file. Save it as a PDF and add it again.',
    xfa: 'Only Adobe Reader can open this form. Print it to PDF from there and add the new file.',
    'no-pages': 'No pages were found in this PDF. Create it again, or ask the sender for a new one.',
    invalid: 'It cannot be opened as a PDF. It may be damaged or a different kind of file. If it opens in another program, print it to PDF from there and add the new file.',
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
  digitallySigned: 'One of the files has a digital signature. It is no longer valid in the new file, even if it can still be seen there.',
  unlocked: 'The downloaded file will not have a password. Be careful who you send it to.',
  attached: (names: string, count: number) => (count === 1
    ? `There is an attached file that no page shows: ${names}. It goes into the new file only if you include it, because it may give away what was on a deleted page.`
    : `There are attached files that no page shows: ${names}. They go into the new file only if you include them, because they may give away what was on a deleted page.`),
  include: 'Include in the new file',
  saveFailed: 'The file could not be saved. Your pages are still here.',
  sourceFailed: (name: string) => `${name} could not be included. Remove its pages and try again.`,
  stillThere: (pages: string) => `Page ${pages} still holds a part of a deleted page. It is out of sight, but whoever gets the file can bring it out.`,
  asPicture: 'Saved as a picture, the page looks the same and holds nothing else. But its text can no longer be selected, and its links stop working.',
  savePicture: 'Save as a picture',
  downloadAnyway: 'Download as it is',
  unsaved: 'Your pages have not been downloaded. Discard them?',
};

export type Texts = typeof texts;
export default texts;
