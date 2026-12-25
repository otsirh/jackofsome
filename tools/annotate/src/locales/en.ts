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
  unsaved: 'You have changes you have not copied or downloaded. Discard them?',
  canvas: 'Image with annotations',
};

export type Texts = typeof texts;
export default texts;
