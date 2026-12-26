/** Apps that say who they are. The name of some of them goes on like that of Safari. */
const APPS = /\bFB(AN|AV|_IAB)\/|\bInstagram\b|\bLine\/\d|\bMicroMessenger\/|\bSnapchat\//;
/** Browsers that are made of the same view as the page inside an app. They save files like any other. */
const BROWSERS = /\b(DuckDuckGo|GSA|OPR|PHX|Quark)\/|Browser\//;

/**
 * Whether this is the name of a view inside an app, such as Messenger, Viber or a mail program, and not that of a browser.
 *
 * Android writes `wv` into it. On an iPhone, an iPad and a Mac all browsers say "Safari/" and a number, and a view does not.
 * Whatever is in doubt is a browser: a warning in one that saves files does more harm than a view that nobody has noticed.
 */
export function isAppView(name: string): boolean {
  if (APPS.test(name)) return true;
  if (BROWSERS.test(name)) return false;
  if (/\bAndroid\b/.test(name)) return /; wv\)/.test(name);
  return /\b(iPhone|iPad|iPod|Macintosh)\b.*\bAppleWebKit\//.test(name) && !/\bSafari\//.test(name);
}

/** Whether the page is open inside another app. Files may not be saved from there: the app itself would have to do it. */
export const isInsideApp = (): boolean => isAppView(navigator.userAgent) && !isInstalled();

/** Opened from the home screen or the Dock, a page has the name of such a view too, but there Safari itself saves the files. */
const isInstalled = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches;
