const texts = {
  dropTitle: 'Drop a PDF here',
  choose: 'Choose a PDF',
  local: 'The file stays in your browser. It is never uploaded.',
  why: 'A black box drawn over text does not remove it: the text stays in the file and can still be copied. Here every page you mark is redrawn as a picture, so nothing is left under the boxes.',
  opening: 'Opening…',
  openErrors: {
    invalid: 'This file cannot be opened as a PDF. It may be damaged or a different kind of file. If it opens in another program, print it to PDF from there and try the new file.',
    word: 'This is a Word file. Open it in Word, Pages or Google Docs, save it as a PDF and drop it here.',
    xfa: 'This is an XFA form, which only Adobe Reader can open. Print it to PDF from there and try the new file.',
    'no-pages': 'No pages were found in this PDF. Create it again, or ask the sender for a new one.',
  },

  box: 'Box',
  remove: 'Delete',
  corners: ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'],
  removed: 'Deleted.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'The arrow keys move it, with Shift in larger steps. Tab takes you to its corners. Delete removes it, and Esc leads back to the tools.',
    corner: 'The arrow keys move it, with Shift in larger steps.',
  },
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

  /** One corner of a box was set with a click, or with a tap. */
  opposite: {
    click: 'Now click the opposite corner. Esc cancels.',
    tap: 'Now tap the opposite corner.',
  },

  digitallySigned: 'This file has a digital signature. It is no longer valid in the new file.',
  unlocked: 'The downloaded file will not have a password. Be careful who you send it to.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Pages ${pages} cannot be read in full, so it is not certain what they carry with them. Put a box on each of them as well, even a small one in an empty spot: then they become pictures too.`
    : `Page ${pages} cannot be read in full, so it is not certain what it carries with it. Put a box on it as well, even a small one in an empty spot: then it becomes a picture too.`),
  undrawn: (page: number) => `The file was not saved. Page ${page} cannot be shown whole here, and something on it would have been lost. Print the document to PDF from another program and try the new file.`,
  noRoom: 'The browser ran out of memory while drawing a page. Close other tabs and try again.',
  saveFailed: 'The file could not be saved. Your boxes are still here. Try again.',
  unsaved: 'You have boxes you have not downloaded. Discard them?',

  done: 'Downloaded and checked',
  checked: 'Checked',
  nowPictures: (count: number) => (count === 1 ? '1 page is now a picture, with nothing under its boxes.' : `${count} pages are now pictures, with nothing under their boxes.`),
  alsoPictures: (count: number) => (count === 1
    ? '1 more page is now a picture. It shares an image with a page that has a box, so what you covered was still in it, out of sight.'
    : `${count} more pages are now pictures. They share an image with a page that has a box, so what you covered was still in them, out of sight.`),
  changed: (count: number) => (count === 1
    ? '1 more page is now a picture. Otherwise it would have looked different in the new file.'
    : `${count} more pages are now pictures. Otherwise they would have looked different in the new file.`),
  closed: 'The new file still has attached files or other data that cannot be searched. What you covered may be in there too:',
  closedData: 'data of an unknown kind',
  closedFiles: 'Open the attached files and look through them yourself.',
  closedNext: 'If you put a box on the same page, even a small one in an empty spot, and download again, the page becomes a picture and none of this gets into the new file.',
  fontTells: 'The new file still has a font that tells which letters were under the boxes. From that, someone may guess what you covered:',
  searched: 'The new file was searched for the text that was under the boxes. It is not there:',
  searchedRest: 'The rest of the new file was searched for the text that was under the boxes. It is not there:',
  tooShort: 'A single letter or digit is on nearly every page, so it was not searched for. Look for these yourself:',
  // The sign "\ufffd" is shown for a letter that cannot be read.
  unread: 'The file does not say which letter “\ufffd” is, so the search may have missed these. Look for them yourself:',
  unreadOn: (pages: string, count: number) => `On ${count > 1 ? 'pages' : 'page'} ${pages} the file does not say what every letter is, so the search may have missed something there. Look there yourself.`,
  nothingToSearch: 'There was no text under the boxes to search for: the page is a scan, or the boxes cover only pictures and empty space.',
  renamed: 'The name of the file contained what you covered, so the new file has a different name.',
  blind: 'Text inside pictures and scanned pages cannot be searched. Look through those yourself.',
  dropped: 'The new file leaves out the title, author and bookmarks of the original, and the files attached to the document as a whole. The other pages keep all that they show, comments and filled-in fields included.',

  sticksOut: 'Part of what you covered can still be seen',
  sticksOutWhy: 'The boxes cover these only in part, and what shows beside a box can be enough to read or guess the rest:',
  coverAllNext: 'Cover all of it and download again.',
  coverAll: 'Cover all of it',

  stillThere: 'The same text is in other places too',
  stillThereWhy: 'Nothing is left under the boxes. But what you covered is also written elsewhere, and there it can still be read:',
  outOfSight: 'elsewhere in the file, for example in a stamp or outside the visible part of a page',
  stillThereNext: 'Cover it there as well and download again.',
  coverThere: 'Cover it there too',
  coveredThere: (count: number) => `Boxes added: ${count}. Take a look and download again.`,
  noneAdded: 'No boxes were added. If any of it is still uncovered, cover it by hand and download again.',
  downloadAnyway: 'Download as it is',
  shareAnyway: 'Share as it is',

  unseen: 'Not everything can be shown',
  unseenOn: (pages: string, count: number) => `On ${count > 1 ? 'pages' : 'page'} ${pages} there is something that cannot be shown here, so you may not have seen it. It stays in the file you download. Open the original in another program and look at ${count > 1 ? 'those pages' : 'that page'}. If something there has to disappear, print the document to PDF from that program and start again with the new file.`,
};

export type Texts = typeof texts;
export default texts;
