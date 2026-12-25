const texts = {

  headline: 'Drop a file, get it done',
  lead: 'Nothing to install, no account, no payment. Files are processed in your browser and are never uploaded.',
  drop: 'Drop files here',
  choose: 'Choose files',
  word: 'Word files cannot be opened here yet. Open it in Word, Pages or Google Docs, save it as a PDF and drop it again.',
  office: 'There is no tool for this kind of file yet. Open it in the program it was made with, save it as a PDF and drop it again.',
  image: 'There is no tool for this kind of image yet. Open it in another program, save it as a PDF, JPG or PNG and drop it again.',
  unsupported: 'There is no tool for this kind of file yet.',
  unsupportedTogether: 'No tool can open these files together. Try them one at a time.',
  which: (name: string, count: number) => (count > 1 ? `What should we do with these ${count} files?` : `What should we do with ${name}?`),
  onlyTaken: (names: string, count: number) =>
    `Only ${count > 1 ? 'two files' : 'one file'} at a time can be opened here. Everything but ${names} was left out.`,
  leftOut: (names: string, count: number) => `This tool cannot open ${names}, so ${count > 1 ? 'they were' : 'it was'} left out.`,
  others: (count: number) => `${count} more`,
  tools: 'Tools',
  loading: 'Loading…',
  notFound: 'There is no such page.',
  home: 'Back to start',
  notYet: 'The language has not changed yet.',
  saveFirst: 'If you are working on something, save it before you reload.',
  licenses: 'Open-source licenses',
};

export type Texts = typeof texts;
export default texts;
