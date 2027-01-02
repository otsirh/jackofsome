import type { Locator } from '@playwright/test';

/**
 * Runs in the page before anything else does, and keeps what a screen reader says while the page changes. That is how NVDA was
 * heard to go about it, in Chromium and in Firefox: README, "For somebody who does not see the screen". A test asks for it with
 * `site.heard()`. Two things are a problem in every test: a message that comes together with its place, because it is not said
 * at all, and a title that is not just the name, because both are read out, as in "Rotate: Page 1, button, Rotate".
 *
 * What was said is taken out of the place for it at once. Otherwise a test that looks for a message would find it twice.
 */
export function listenLikeAReader(): void {
  const heard: string[] = [];
  Object.assign(window, { heard });
  const plain = (words: string | null) => (words ?? '').replace(/\s+/g, ' ').trim();
  const isPolite = (place: Element) => (place.getAttribute('aria-live') ?? (place.getAttribute('role') === 'status' ? 'polite' : 'off')) === 'polite';
  const within = (element: Element, kind: string) => [...(element.matches(kind) ? [element] : []), ...element.querySelectorAll(kind)];

  /** `isScreen`: it has come with all that a tool shows from the start. That is no news, unless it is a message. */
  const hearWithPlaces = (came: Element, isScreen: boolean) => {
    for (const alert of within(came, '[role=alert]')) if (plain(alert.textContent)) heard.push(plain(alert.textContent));
    for (const place of within(came, '[aria-live], [role=status]')) {
      const words = plain(place.textContent);
      if (!words || !isPolite(place) || (isScreen && !place.closest('.notice'))) continue;
      console.error(`No screen reader says "${words.slice(0, 80)}", because it has come together with its place. \`<Status>\` of the kit is heard`);
    }
  };
  const readTitle = (element: HTMLElement) => {
    const [title, name] = [plain(element.title), plain(element.getAttribute('aria-label') ?? element.textContent)];
    if (name && title !== name) console.error(`A screen reader says "${name}", and its title "${title}" as well. It does not if the two are the same`);
  };

  const TITLED = 'button[title], a[title]';
  new MutationObserver((changes) => {
    const came = changes.flatMap(({ addedNodes }) => [...addedNodes]).filter((node) => node.isConnected);
    const isScreen = came.some((node) => node instanceof Element && within(node, 'main, [role=toolbar]').length > 0);
    const titled = new Set<Element>();
    for (const { type, target, addedNodes } of changes) {
      const element = target instanceof Element ? target : target.parentElement;
      const around = element?.closest(TITLED);
      if (around) titled.add(around);
      if (type === 'attributes') continue;
      // Chromium lets it read the title again when the words in the button change.
      if (around === document.activeElement && around) heard.push(plain((around as HTMLElement).title));
      const place = element?.closest('[aria-live], [role=status], [role=alert]');
      // What has gone again by now was not there for long enough.
      for (const node of type === 'characterData' ? [target] : [...addedNodes].filter((added) => added.isConnected)) {
        if (place && isPolite(place)) {
          if (plain(node.textContent)) heard.push(plain(node.textContent));
          if (place.matches('[data-said]')) (node as ChildNode).remove();
        } else if (node instanceof Element) hearWithPlaces(node, isScreen);
        if (node instanceof Element) for (const button of within(node, TITLED)) titled.add(button);
      }
    }
    for (const button of titled) readTitle(button as HTMLElement);
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label'] });
}

/**
 * Presses it as the browser does when a screen reader asks for it, measured with NVDA on 2027-01-02. Chromium 158 makes up a whole
 * press with a mouse, of which nobody has counted the clicks, and Firefox 159 one without a pointer. The button has the focus by then.
 */
export const pressLikeAReader = (button: Locator): Promise<void> => button.evaluate(async (element: HTMLElement) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  const press = { bubbles: true, cancelable: true, composed: true, view: window, clientX: left + width / 2, clientY: top + height / 2 };
  const mouse = { ...press, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  element.focus();
  const events = navigator.userAgent.includes('Firefox')
    ? [
        new MouseEvent('mousedown', { ...press, detail: 1 }),
        new MouseEvent('mouseup', { ...press, detail: 1 }),
        new MouseEvent('click', { ...press, detail: 1 }),
      ]
    : [
        new PointerEvent('pointerdown', { ...mouse, buttons: 1 }),
        new MouseEvent('mousedown', { ...press, detail: 0, buttons: 1 }),
        new PointerEvent('pointerup', mouse),
        new MouseEvent('mouseup', { ...press, detail: 0 }),
        new PointerEvent('click', { ...mouse, detail: 1, buttons: 1 }),
      ];
  for (const event of events) {
    // From the browser itself each one comes when the page has done with the one before.
    await null;
    element.dispatchEvent(event);
  }
});
