const move = 'The arrow keys move it, with Shift in larger steps.';
const leave = 'Delete removes it, and Esc leads back to the tools.';

const texts = {

  dropTitle: 'Paste a screenshot with ⌘V or Ctrl+V, or drop an image here',
  choose: 'Choose an image',
  paste: 'Paste',
  local: 'The image stays in your browser. It is never uploaded.',
  openFailed: 'This browser cannot open that image. Try a PNG or JPG.',
  nothingToPaste: 'There is no copied image, or the browser does not give access to it. Try ⌘V or Ctrl+V.',
  tools: {
    select: 'Select', arrow: 'Arrow', box: 'Box', ellipse: 'Circle', marker: 'Highlight',
    pen: 'Pen', text: 'Text', step: 'Number', hide: 'Hide', crop: 'Crop',
  },
  hints: {
    select: 'Click something to move or change it.',
    arrow: 'Drag towards what you want to point at.',
    box: 'Drag around a part of the image.',
    ellipse: 'Drag around a part of the image.',
    marker: 'Drag over what you want to highlight.',
    pen: 'Draw freely.',
    text: 'Click where you want to write.',
    step: 'Click to place the next number.',
    hide: 'Drag over what must not be seen. It is covered completely and cannot be recovered from the finished image.',
    crop: 'Drag around the part to keep.',
  },
  twoFingers: 'Two fingers move the image.',

  /** One corner was set with a click, or with a tap. Of an arrow, it is the beginning. */
  opposite: {
    click: 'Now click the opposite corner. Esc cancels.',
    tap: 'Now tap the opposite corner.',
  },
  target: {
    click: 'Now click what the arrow should point at. Esc cancels.',
    tap: 'Now tap what the arrow should point at.',
  },

  keys: {
    put: 'Without a mouse, press Enter and it appears in the middle.',
    crop: 'Without a mouse, press Enter and a frame appears in the middle.',
    select: 'Without a mouse, go to it with the Tab key.',
    pen: 'Drawing needs a mouse, a finger or a pen.',
    typing: 'Press Esc when you are done.',
    arrow: `${move} Tab takes you to its two ends. ${leave}`,
    area: `${move} Tab takes you to its corners. ${leave}`,
    text: `Enter opens the text. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Tab takes you to its corners. Enter crops the image, and Esc leaves it as it is.`,
    handle: move,
  },
  names: { marker: 'Highlight', pen: 'Pen stroke', step: (n: number) => `Number ${n}`, hide: 'Hidden part', frame: 'Part to keep' },
  ends: ['Start', 'Tip'],
  corners: ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'],
  removed: 'Deleted.',
  cropped: 'The image is cropped.',
  colors: { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', black: 'Black', white: 'White' },
  sizes: ['Thin', 'Medium', 'Thick'],
  undo: 'Undo',
  redo: 'Redo',
  remove: 'Delete',
  uncrop: 'Bring back the whole image',
  other: 'Another image',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'The browser did not allow copying. Download the image instead.',
  download: 'Download',
  downloadFailed: 'The image could not be saved. Your changes are still here. Try cropping a smaller part.',
  tooLarge: 'This image is too large for this browser. Your changes are still here. Try cropping a smaller part.',
  capped: 'This browser has no room for an image this large, so it came out smaller.',
  tooLong: 'The text is too long for the image, and its end will be missing. Make it shorter.',
  unsaved: 'You have changes you have not copied or downloaded. Discard them?',
  canvas: 'Image with annotations',
};

export type Texts = typeof texts;
export default texts;
