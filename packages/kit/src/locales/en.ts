const texts = {
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Failed',
  undone: 'Undone.',
  redone: 'Redone.',
  openFile: 'Open file',
  opening: 'Opening…',
  clear: 'Clear',
  earlier: 'Your earlier text is not lost.',
  bringBack: 'Bring it back',
  onlyPart: (file: string) => `This text is too large to edit here${file && ` (${file})`}. The box shows only a part of it, but everything else on this page uses all of it.`,
  show: 'Show',
  close: 'Close',
  notText: 'This is not a text file.',
  notOpened: 'This browser could not open the file. Reload the page and try again. If that does not help, update the browser or use another one.',
  saveFirst: 'If you are working on something, save it before you reload.',
  outdated: 'The file was made without your latest changes. Download it again.',
  onlyTaken: (names: string, count: number) =>
    `Only ${count > 1 ? 'two files' : 'one file'} at a time can be opened here. Everything but ${names} was left out.`,
  others: (count: number) => `${count} more`,
  fileFailures: {
    folder: 'This is a folder. Open it and drop the file that you need.',
    noRoom: 'This file is too large for this browser. Try another browser or a smaller file.',
    nothing: 'There is nothing in this folder that can be opened here.',
    tooMany: 'There are too many files in this folder and in the folders inside it. Drop a smaller one, or only the files that you need.',
    unreadable: 'The file could not be read. It may have been moved, deleted or changed since it was chosen. Choose it again.',
  },
  late: (count: number): string => (count > 1
    ? 'The files have not arrived yet. They may still be on their way from the cloud or from another computer. We will go on with them as soon as they are here.'
    : 'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.'),
  fileList: {
    download: 'Download',
    downloadAll: 'Download all',
    share: 'Share',
    packing: 'Preparing…',
    packingFailed: 'The files could not be put together. Download them one by one.',
    remove: 'Remove',
    waiting: 'Waiting…',
    before: 'This was made with the previous settings.',
    now: 'now',
    becomes: (before: string, after: string) => `${before}, now ${after}`,
  },
  characters: {
    tab: 'tab',
    noBreak: (code: string) => `no-break space (${code})`,
    space: (code: string) => `special space (${code})`,
    unseen: (code: string) => `invisible character (${code})`,
    other: (code: string) => `special character (${code})`,
    wide: 'wide form',
    narrow: 'narrow form',
  },
};

export type Texts = typeof texts;
export default texts;
