const texts = {

  dropTitle: 'Drop images here',
  choose: 'Choose images',
  local: 'The images stay in your browser. They are never uploaded.',
  format: 'Format',
  maxBytes: 'File up to',
  maxSide: 'Longest side up to',
  pixels: 'px',
  unreadable: (example: string) => `This size cannot be read. Type it like this: ${example}.`,
  add: 'Add images',
  download: 'Download',
  downloadAll: 'Download all',
  packing: 'Preparing…',
  remove: 'Remove',
  waiting: 'Waiting…',
  working: 'Working…',
  failures: {
    open: 'This browser cannot open this image.',
    tooLarge: 'This image is too large for this browser. Set a shorter longest side.',
    packing: 'The files could not be put together. Download them one by one.',
  },
  before: 'This was made with the settings before.',
  capped: 'This browser has no room for an image this large, so it came out smaller.',
  still: 'An animation becomes a still image.',
  clean: 'The new files carry nothing from the camera, such as where the photo was taken.',
};

export type Texts = typeof texts;
export default texts;
