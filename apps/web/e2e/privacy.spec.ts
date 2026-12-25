import { expect, test } from '@jackofsome/e2e';

/** An address that belongs to nobody. Should the page get through to it, the request ends in the test. */
const ELSEWHERE = 'https://elsewhere.test/';

/** The ways a page can send something out, or call for something from outside, and what in the policy stands before each. */
const WAYS = {
  fetch: 'connect-src', beacon: 'connect-src', request: 'connect-src', events: 'connect-src', socket: 'connect-src',
  picture: 'img-src', video: 'media-src', font: 'font-src', style: 'style-src-elem', script: 'script-src-elem', module: 'script-src-elem',
  frame: 'frame-src', object: 'object-src', form: 'form-action',
};

test('nothing gets out of the page, whichever way it is sent', async ({ page, site }) => {
  const arrived: string[] = [];
  await page.route(`${ELSEWHERE}**`, (route) => {
    arrived.push(route.request().url());
    return route.fulfill({ body: '', headers: { 'access-control-allow-origin': '*' } });
  });
  await site.open('/');
  site.expectError(/elsewhere\.test/);

  const stopped = await page.evaluateHandle((elsewhere) => {
    const found: Record<string, string> = {};
    document.addEventListener('securitypolicyviolation', ({ blockedURI, effectiveDirective }) => {
      // Of a frame and an object only the host is named.
      found[new URL(blockedURI).pathname.slice(1) || effectiveDirective.replace('-src', '')] = effectiveDirective;
    });
    const add = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, attributes: Partial<HTMLElementTagNameMap[Tag]>) => {
      const element = Object.assign(document.createElement(tag), attributes);
      document.body.append(element);
      return element;
    };
    const ways: ((address: string) => void)[] = [
      function fetch(address) { void window.fetch(address, { method: 'POST', body: 'a file' }).catch(() => {}); },
      function beacon(address) { navigator.sendBeacon(address, 'a file'); },
      function request(address) {
        const request = new XMLHttpRequest();
        request.open('POST', address);
        request.send('a file');
      },
      function events(address) { new EventSource(address); },
      function socket(address) { new WebSocket(address.replace('https', 'wss')); },
      function picture(src) { new Image().src = src; },
      function video(src) { add('video', { src }); },
      function font(address) { void new FontFace('Elsewhere', `url(${address})`).load().catch(() => {}); },
      function style(href) { add('link', { rel: 'stylesheet', href }); },
      function script(src) { add('script', { src }); },
      function module(address) { void import(/* @vite-ignore */ address).catch(() => {}); },
      function frame(src) { add('iframe', { src }); },
      function object(data) { add('object', { data }); },
      function form(action) { add('form', { action, method: 'post' }).submit(); },
    ];
    for (const way of ways) {
      try {
        way(elsewhere + way.name);
      } catch {
        // Some browsers refuse a few of them on the spot.
      }
    }
    return found;
  }, ELSEWHERE);
  await expect.poll(() => stopped.jsonValue()).toEqual(WAYS);
  expect(arrived).toEqual([]);
});
