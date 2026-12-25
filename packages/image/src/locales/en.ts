const texts = {
  cutOff: 'The file is not complete: part of the image is missing. Download or copy it again.',
  refused: 'This browser does not let the site read back what it has drawn. The picture would have come out wrong, so it was not made.',
  allow: 'Allow this site to use canvas image data and try again. If the browser does not ask by itself, click the small picture icon at the start of the address bar.',
  still: 'Still not allowed. If the browser neither asks nor shows such an icon, use another browser.',
  again: 'Try again',
};

export type Texts = typeof texts;
export default texts;
