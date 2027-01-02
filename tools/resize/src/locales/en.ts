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
  working: 'Working…',
  failures: {
    open: 'This browser cannot open this image.',
    tooLarge: 'This image is too large for this browser. Set a lower limit for the longest side.',
  },
  capped: 'This browser has no room for an image this large, so it came out smaller.',
  clean: 'The new files carry nothing from the camera, not even where the photo was taken.',
};

export type Texts = typeof texts;
export default texts;
