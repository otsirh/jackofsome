const texts = {
  cutOff: 'The file is not complete: part of the image is missing. Download or copy it again.',
  mistake: 'There is a mistake in this drawing, so browsers cannot show it. Open it in the program that it was made with and save it again.',
  endless: 'This drawing repeats its parts so many times that the browser would never finish it. In the program that it was made with, save it as a PNG.',
  blank: 'There is nothing to see in this drawing.',
  lacksPictures: 'Some pictures in this drawing are in other files, and those are not here. In the program that it was made with, embed them and save it again.',
  lacksFonts: (names: string, count: number) =>
    `This browser does not have the ${count > 1 ? 'fonts' : 'font'} ${names}, so the text in this drawing looks different. In the program that it was made with, turn the text into outlines (curves) and save it again.`,
  animated: 'An animation becomes a still image.',
  refused: 'This browser does not let the site read back what it has drawn. The picture would have come out wrong, so it was not made.',
  allow: 'Allow this site to use canvas image data and try again. If the browser does not ask by itself, click the small picture icon at the start of the address bar.',
  still: 'Still not allowed. If the browser neither asks nor shows such an icon, use another browser.',
  again: 'Try again',
};

export type Texts = typeof texts;
export default texts;
