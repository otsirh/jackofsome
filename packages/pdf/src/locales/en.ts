const texts = {
  title: 'This file is password protected',
  password: 'Password',
  show: 'Show password',
  wrong: 'Wrong password. Try again.',
  open: 'Open',
  cancel: 'Cancel',
  notYet: 'This page cannot be shown whole yet.',
  unread: 'Something on this page cannot be shown here. It stays in the file.',
  unshown: 'This page cannot be shown here. What is on it stays in the file.',
  print: 'To print, download the PDF and print that file.',
  portfolio: 'This PDF is a portfolio: the documents in it are attached files, and this tool works only on its cover. Save the ones you need with Adobe Reader and open them here.',
};

export type Texts = typeof texts;
export default texts;
