const texts = {
  title: 'This file is password protected',
  password: 'Password',
  show: 'Show password',
  wrong: 'Wrong password. Try again.',
  open: 'Open',
  cancel: 'Cancel',
  otherLock: 'This PDF is protected. Only certain people or programs can open it, and no password opens it here. If it opens for you in another program and its owner allows it, save a copy without this protection from there, or print it to PDF, and open the new file here.',
  notYet: 'This page cannot be shown whole yet.',
  unread: 'Something on this page cannot be shown here. It stays in the file.',
  unshown: 'This page cannot be shown here. What is on it stays in the file.',
  print: 'To print, download the PDF and print that file.',
  portfolio: 'This PDF is a portfolio: the documents in it are attached files, and this tool works only on its cover. Save the ones you need with Adobe Reader and open them here.',
  wrapper: 'This PDF is only a cover. The document itself is inside it and protected: only certain people or programs can open it, and this tool cannot. If it opens for you in another program and its owner allows it, save a copy without this protection from there, or print it to PDF, and open the new file here.',
  lockedFiles: 'The files attached to this PDF are password protected. They will not be in the new file, but you can still open them from the original, for example with Adobe Reader.',
};

export type Texts = typeof texts;
export default texts;
