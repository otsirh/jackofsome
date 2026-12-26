import type { BrowserContext } from '@playwright/test';

/**
 * What a real iPhone does, and Playwright's does not: it is Safari's engine on a computer, in a small window. Each was seen
 * in the Safari of iOS 27.3.
 */
export async function beLikeAnIphone(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    // Playwright sends touches and says that there is no touch screen.
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });

    // Instead of saving a PDF, it goes to it as to another page. Pictures, archives and all other files it saves.
    const types = new Map<string, string>();
    const { createObjectURL } = URL;
    URL.createObjectURL = (blob) => {
      const address = createObjectURL.call(URL, blob);
      types.set(address, (blob as Blob).type);
      return address;
    };
    const { click } = HTMLAnchorElement.prototype;
    HTMLAnchorElement.prototype.click = function () {
      if (types.get(this.href) === 'application/pdf') console.error(`An iPhone does not save ${this.download}, but shows it in place of the page`);
      click.call(this);
    };
  });
}
