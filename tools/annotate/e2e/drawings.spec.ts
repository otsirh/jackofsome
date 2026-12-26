import { expect, test, textFile } from '@jackofsome/e2e';

const GREEN = '#208040';
/**
 * Nothing is behind it, and there is a web page in it, which some programs use for text. Chrome and Safari do not let anybody
 * read a canvas with one on it.
 */
const logo = textFile('logo.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 550">
  <rect x="100" y="100" width="900" height="350" fill="${GREEN}"/><image href="photo.jpg" width="50" height="50"/>
  <foreignObject width="1100" height="550">
    <p xmlns="http://www.w3.org/1999/xhtml" style="margin:300px 0 0 200px;font:100px Nowhere Sans, sans-serif">Name</p>
  </foreignObject>
</svg>`);

test('a drawing is marked and saved with nothing behind it, and says what is missing in it', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(logo);
  await expect(page.getByRole('status')).toHaveText([
    /^Some pictures in this drawing are in other files, and those are not here\./, /^This browser does not have the font Nowhere Sans, /,
  ]);
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [500, 300], 1100);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));

  expect(saved.name).toBe('logo-marked.png');
  const look = await looks.picture(saved);
  expect([look.width, look.height]).toEqual([2200, 1100]);
  expect(look.at(20, 1080)).toBe('#00000000');
  expect(look.at(600, 400)).toBeColor(GREEN);
  // The line has a thickness, which is larger on a phone.
  expect(look.find('#e0261b')).toBeNear({ x: 200, y: 200, width: 800, height: 400 }, 30);
  // What was written is there too.
  expect(look.part({ x: 400, y: 600, width: 600, height: 200 }).find('#000000')).toBeNear({ height: 150 }, 40);
});
