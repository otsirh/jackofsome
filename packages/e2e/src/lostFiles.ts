import type { Page, Route } from '@playwright/test';

/**
 * From now on these files of the site do not come. Instead there is no answer; or the home page, as from a hotel network
 * or from a host that answers everything with it; or there is a new version of the site, which has other files, and our
 * host says 404. Returns what brings them back. For a page without any connection there is `context.setOffline()`.
 */
export async function loseFiles(page: Page, files: RegExp, instead: 'no answer' | 'the home page' | 'a new version'): Promise<() => void> {
  const home = await (await page.request.get('/')).text();
  let areLost = true;
  const send = (body: string, status = 200) => (route: Route) =>
    areLost ? route.fulfill({ status, contentType: 'text/html', body }) : route.fallback();
  if (instead === 'no answer') await page.route(files, (route) => (areLost ? route.abort() : route.fallback()));
  if (instead === 'the home page') await page.route(files, send(home));
  if (instead === 'a new version') {
    await page.route(files, send('Not found', 404));
    // The script it starts with is named after what is in it.
    await page.route(/\/$/, send(home.replace(/index-[^"]+\.js/, 'index-new.js')));
  }
  // The routes stay where they are. To take one away while it answers a request is an error.
  return () => {
    areLost = false;
  };
}

/**
 * From now on these files of the site are long in coming: they are here once `letGo` is called. `asked` are the names of
 * those that somebody waits for. With `about` it is only for those with these words in them, whatever the build has called them.
 */
export async function holdFiles(page: Page, files: RegExp, about = ''): Promise<{ asked: string[]; letGo: () => void }> {
  const asked: string[] = [];
  let areHeld = true;
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve)).then(() => (areHeld = false));
  await page.route(files, async (route) => {
    if (!areHeld) return route.fallback();
    const answer = await route.fetch();
    if ((await answer.text()).includes(about)) {
      asked.push(route.request().url().replace(/^.*\//, ''));
      await free;
    }
    await route.fulfill({ response: answer });
  });
  return { asked, letGo };
}
