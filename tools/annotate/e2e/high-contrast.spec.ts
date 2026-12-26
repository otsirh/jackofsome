import { expect, png, test } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

const COLORS = { Red: '#e0261b', Yellow: '#ffd21f', Green: '#1c9a4b', Blue: '#1f62e0', Black: '#14181b', White: '#ffffff' };

test('the colors and the sizes to draw with can be told apart in high contrast', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(png('shot.png', 600, 400, '#ffffff'));
  const look = (name: string) => looks.screen(page.getByRole('button', { name, exact: true }));
  /** How many pixels the line on a button is high, up and down through its middle. At its sides there is nothing. */
  const height = async (name: string) => {
    const button = await look(name);
    const middle = Array.from({ length: button.height - 8 }, (_, y) => button.at(button.width / 2, y + 4));
    return middle.filter((color) => color !== button.at(4, button.height / 2)).length;
  };
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    for (const [name, color] of Object.entries(COLORS)) {
      const button = await look(name);
      expect(button.at(button.width / 2, button.height / 2), name).toBeColor(color);
    }
    const [thin, medium, thick] = [await height('Thin'), await height('Medium'), await height('Thick')];
    expect(thin).toBeGreaterThan(1);
    expect(medium).toBeGreaterThan(thin);
    expect(thick).toBeGreaterThan(medium);
  }
});
