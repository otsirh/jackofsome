const texts = {
  dropTitle: 'Drop a PDF here',
  choose: 'Choose a PDF',
  local: 'The file stays in your browser. It is never uploaded.',
  why: 'A black box drawn over text does not remove it: the text stays in the file and can still be copied. Here every page you mark is redrawn as a picture, so nothing is left under the boxes.',
  opening: 'Opening…',
  openErrors: {
    invalid: 'This file cannot be opened as a PDF. It may be damaged or a different kind of file.',
    word: 'This is a Word file. Open it in Word, Pages or Google Docs, save it as a PDF and drop it here.',
    xfa: 'This is an XFA form, which only Adobe Reader can open. Print it to PDF from there and try the new file.',
  },

  box: 'Box',
  remove: 'Delete',
  resize: 'Resize',
  undo: 'Undo',
  redo: 'Redo',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomFit: 'Fit width',
  otherFile: 'Another file',
  download: 'Download PDF',
  redacting: (page: number, pages: number) => `Page ${page} of ${pages}…`,
  checking: 'Checking…',
  page: (n: number) => `Page ${n}`,
  becomesPicture: 'Becomes a picture',

  hint: 'Drag over what has to disappear. On a touch screen press and hold first, or tap “Box” and move it into place.',
  pictures: 'A page with a box is saved as a picture: its text can no longer be selected or searched. Pages without a box stay as they are.',

  digitallySigned: 'This file has a digital signature. It is no longer valid in the new file.',
  unlocked: 'The downloaded file will not have a password. Be careful who you send it to.',
  unreadable: (pages: string) => `Page ${pages} cannot be read in full, so it is not certain what it carries with it. Put a box on it as well, even a small one in an empty spot: then it becomes a picture too.`,
  noRoom: 'The browser ran out of memory while drawing a page. Close other tabs and try again.',
  misread: 'The browser did not give back the page as it was drawn, so nothing was saved. If it asks whether this site may use canvas image data, allow it and try again: some browsers guard that data so that sites cannot recognise them. If it does not ask, close other tabs and try again.',
  saveFailed: 'The file could not be saved. Your boxes are still here. Try again.',
  unsaved: 'You have boxes you have not downloaded. Discard them?',

  done: 'Downloaded and checked',
  nowPictures: (count: number) => (count === 1 ? '1 page is now a picture, with nothing under its boxes.' : `${count} pages are now pictures, with nothing under their boxes.`),
  searched: 'The new file was searched for the text that was under the boxes. It is not there:',
  nothingToSearch: 'There was no text under the boxes to search for: the page is a scan, or the boxes cover only pictures.',
  renamed: 'The name of the file contained what you covered, so the new file has a different name.',
  blind: 'Text inside pictures and scanned pages cannot be searched. Look through those yourself.',
  dropped: 'The new file leaves out the title, author, bookmarks and attached files of the original. Pages without a box keep everything they had, comments and filled-in fields included.',

  stillThere: 'The same text is in other places too',
  stillThereWhy: 'Nothing is left under the boxes. But what you covered is also written elsewhere, and there it can still be read:',
  outOfSight: 'in the file, where no page shows it',
  stillThereNext: 'Cover it there as well and download again.',
  coverThere: 'Cover it there too',
  coveredThere: (count: number) => `Boxes added: ${count}. Take a look and download again.`,
  noneAdded: 'No boxes were added. If any of it is still uncovered, cover it by hand and download again.',
  downloadAnyway: 'Download as it is',
};

export type Texts = typeof texts;
export default texts;
