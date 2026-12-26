import { afterEach, describe, expect, test, vi } from 'vitest';
import { isAppView, isInsideApp } from '../src/insideApp.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
/** An iPad says the same, because it asks for the pages of a computer. */
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const ANDROID_VIEW = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36';

/** Written down from memory on 2026-12-26, except for the views of Apple and the browsers that run the tests here. */
const BROWSERS = {
  'Safari on an iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  'Safari on an iPad': `${IPAD} Version/17.7 Mobile/15E148 Safari/604.1`,
  'Safari on a Mac': `${MAC} Version/26.0 Safari/605.1.15`,
  'Chrome on an iPhone': `${IPHONE} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`,
  'Firefox on an iPhone': `${IPHONE} FxiOS/133.0 Mobile/15E148 Safari/605.1.15`,
  'Edge on an iPhone': `${IPHONE} Version/17.0 EdgiOS/131.0.2903.68 Mobile/15E148 Safari/605.1.15`,
  'Brave on an iPhone, which calls itself Safari': `${IPHONE} Version/17.7 Mobile/15E148 Safari/604.1`,
  'Opera on an iPhone': `${IPHONE} Version/17.7 Mobile/15E148 Safari/604.1 OPT/5.2.0`,
  'DuckDuckGo on an iPhone': `${IPHONE} Version/17.7 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15`,
  'DuckDuckGo on a Mac': `${MAC} Version/17.6 Safari/605.1.15 Ddg/17.6`,
  'the Google app on an iPhone': `${IPHONE} GSA/343.0.695551749 Mobile/15E148 Safari/604.1`,
  'UC Browser on an iPhone, which leaves Safari out': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X; en-US) AppleWebKit/537.51.1 (KHTML, like Gecko) Mobile/20H19 UCBrowser/12.8.1.1200 Mobile AliApp(TUnionSDK/0.1.20)',
  'Chrome on Android, also when the site is installed with it': `${ANDROID} Chrome/131.0.0.0 Mobile Safari/537.36`,
  'Edge on Android': `${ANDROID} Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0`,
  'Opera on Android': `${ANDROID} Chrome/130.0.0.0 Mobile Safari/537.36 OPR/86.0.0.0`,
  'Samsung Internet': `${ANDROID} SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36`,
  'DuckDuckGo on Android': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile DuckDuckGo/5 Safari/537.36',
  'Opera Mini, which is made of such a view': `${ANDROID_VIEW} OPR/85.0.2254.74504`,
  'the Google app on Android, which is made of one too': `${ANDROID_VIEW} GSA/15.46.35.28.arm64`,
  'Firefox on Android': 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  'Firefox on a Mac': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Chrome on a Mac': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Edge on Windows': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  'GNOME Web on Linux': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
};
const VIEWS = {
  'any app on an iPhone, such as Viber': `${IPHONE} Mobile/15E148`,
  'any app on an iPad': `${IPAD} Mobile/15E148`,
  'any app on a Mac, or on an iPad that asks for the pages of a computer': MAC,
  'any app on Android': ANDROID_VIEW,
  'any app on Android, in the shorter name that is to come': 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  'Facebook on an iPhone': `${IPHONE} Mobile/21H16 [FBAN/FBIOS;FBAV/490.0.0.37.104;FBBV/665337277;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.7;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]`,
  'Messenger on an iPhone, if its name goes on like Safari': `${IPHONE} Version/17.7 Mobile/15E148 Safari/604.1 [FBAN/MessengerForiOS;FBAV/485.0.0.35.109;FBDV/iPhone15,2;FBSV/17.7]`,
  'Facebook on Android': `${ANDROID_VIEW} [FB_IAB/FB4A;FBAV/490.0.0.50.82;]`,
  'Instagram on an iPhone': `${IPHONE} Mobile/21H16 Instagram 358.1.2.28.100 (iPhone15,2; iOS 17_7; en_US; en; scale=3.00; 1179x2556; 661414632)`,
  'Instagram on Android': `${ANDROID_VIEW} Instagram 358.0.0.51.95 Android (34/14; 480dpi; 1080x2125; samsung; SM-S911B; dm1q; qcom; en_US; 661414632)`,
  'Line on an iPhone': `${IPHONE} Mobile/15E148 Safari Line/14.19.2`,
  'Line on Android': `${ANDROID_VIEW} Line/14.19.1/IAB`,
  'Snapchat on an iPhone, which says that it is like Safari': `${IPHONE} Version/17.7 Mobile/15E148 Snapchat/13.17.0.42 (like Safari/8618.3.11.10.5, panda)`,
};

describe('a browser is not taken for a view inside an app', () => {
  test.each(Object.entries(BROWSERS))('%s', (_, name) => expect(isAppView(name)).toBe(false));
});

describe('a view inside an app is known by its name', () => {
  test.each(Object.entries(VIEWS))('%s', (_, name) => expect(isAppView(name)).toBe(true));
});

describe('a page that was put on the home screen or into the Dock is no app of somebody else, although its name is that of a view', () => {
  const isInside = (userAgent: string, standalone: boolean | undefined, displayMode: string) => {
    vi.stubGlobal('navigator', { userAgent, standalone });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes(`(display-mode: ${displayMode})`) }));
    return isInsideApp();
  };
  afterEach(() => vi.unstubAllGlobals());

  test.each([
    ['on an iPhone', VIEWS['any app on an iPhone, such as Viber'], true, 'browser'],
    ['on an iPhone, with a window of its own', VIEWS['any app on an iPhone, such as Viber'], true, 'standalone'],
    ['on a Mac', MAC, undefined, 'standalone'],
    ['where the window has a button for reloading, as our manifest asks', MAC, undefined, 'minimal-ui'],
  ])('%s', (_, name, standalone, displayMode) => expect(isInside(name, standalone, displayMode)).toBe(false));

  test('and without that it is one', () => {
    expect(isInside(VIEWS['any app on an iPhone, such as Viber'], false, 'browser')).toBe(true);
    // Some views fill the screen, and say so.
    expect(isInside(ANDROID_VIEW, undefined, 'fullscreen')).toBe(true);
  });
});
