const texts = {
  dropTitle: 'Drop a PDF here',
  choose: 'Choose a PDF',
  local: 'The file stays in your browser. It is never uploaded.',
  opening: 'Opening…',
  failures: {
    word: 'This is a Word file. Save it as a PDF and add it again.',
    xfa: 'Only Adobe Reader can open this form. Print it to PDF from there and add the new file.',
    'no-pages': 'No pages were found in this PDF. Create it again, or ask the sender for a new one.',
    invalid: 'It cannot be opened as a PDF. It may be damaged or a different kind of file.',
  },
  limit: 'File up to',
  other: 'Another file',
  download: 'Download',
  pages: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  askLimit: 'Type the largest size the file may have.',
  already: 'The file is already small enough.',
  working: 'Working…',
  progress: (attempt: number, picture: number, pictures: number) => `Try ${attempt}: picture ${picture} of ${pictures}`,
  recoded: (count: number) => (count === 1 ? '1 picture was saved again, smaller.' : `${count} pictures were saved again, smaller.`),
  lossless: 'Nothing was lost: the file was only packed more tightly.',
  short: (limit: string) => `It cannot get down to ${limit}. This is the smallest it can be made.`,
  cannot: 'This file cannot be made smaller.',
  rest: (size: string) => `${size} of the file is text, fonts, drawings and pictures of kinds that are left as they are.`,
  floor: 'The pictures are as small as they are made here. Any smaller, and small print in them could no longer be read.',
  gaveUp: 'Some pictures could not be saved again: the browser may be short of memory. Another browser or a computer may do better.',
  failed: 'The file could not be made smaller. It may be damaged.',
  digitallySigned: 'This file has a digital signature. It stays visible in the new file but is no longer valid.',
  unlocked: 'The downloaded file will not have a password. Be careful who you send it to.',
  kept: 'Text stays text: it can still be searched and copied. Only the pictures in the file are saved again, with fewer pixels and a little more roughly.',
};

export type Texts = typeof texts;
export default texts;
