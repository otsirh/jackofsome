/** One step on the way to something on the page, in the words of Playwright's locators. The next step looks inside what this one has found. */
export type Step =
  | { css: string }
  | { role: string; name?: string; exact?: boolean }
  | { text: string; exact?: boolean }
  | { label: string; exact?: boolean }
  /** Of several only this one. The last one is -1. */
  | { nth: number };

export interface Point {
  x: number;
  y: number;
}

/** What the page has for the tests, as `hand`. */
export interface Hand {
  find(steps: Step[]): HTMLElement[];
  /** Waits for it, and throws if there are several. */
  one(steps: Step[]): Promise<HTMLElement>;
  isSeen(element: Element): boolean;
  /** Where on the screen a finger finds it, or why it does not. */
  reach(steps: Step[], place?: Point): Promise<Point | string>;
  /** Gives the site a file, as if it had been chosen. */
  give(field: HTMLInputElement, files: { name: string; type: string; address: string }[]): Promise<void>;
  touch(what: 'down' | 'move' | 'up', x: number, y: number): void;
  press(key: string): void;
  /** Goes to another page once it is told that this is done. What a page is still sending is lost when it is left. */
  goTo(address: string): void;
  /** Writes where the cursor is, in the place of what is selected. */
  write(text: string): void;
}

declare global {
  interface Window {
    hand: Hand;
  }
}

/**
 * Runs in every page in the Safari of an iPhone, before anything of the site. No program can do there from outside what
 * Playwright does in its own browsers. So the page itself asks what to do next, does it, and tells what has come of it and what
 * goes wrong meanwhile (`iphonePage.ts`).
 *
 * It is sent as text, so it uses nothing that stands outside of it.
 */
export function lendHand(home: string): void {
  const page = crypto.randomUUID();
  const send = (what: string, body?: BodyInit) => fetch(`${home}/${what}`, { method: 'POST', headers: { page, address: location.href }, body });
  const tell = (kind: 'error' | 'console', text: string) => void send(kind, text).catch(() => {});

  const describe = (value: unknown): string => {
    const { name, message, cause } = (value ?? {}) as Error;
    if (message === undefined) return typeof value === 'object' ? JSON.stringify(value) : String(value);
    return `${name}: ${message}${cause === undefined ? '' : `, because of ${describe(cause)}`}`;
  };
  addEventListener('error', ({ error, message }) => tell('error', error ? describe(error) : message));
  addEventListener('unhandledrejection', ({ reason }) => tell('error', describe(reason)));
  const { error: complain } = console;
  console.error = (...words) => {
    tell('console', words.map(describe).join(' '));
    complain.apply(console, words);
  };

  // Safari asks whether to save it, and nobody is there to answer.
  const { click } = HTMLAnchorElement.prototype;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return click.call(this);
    const { download, href } = this;
    void fetch(href).then((file) => file.blob()).then((file) => {
      if (file.type === 'application/pdf') tell('error', `Safari does not save ${download}, but shows it in place of the page`);
      return send(`saved/${encodeURIComponent(download)}`, file);
    });
  };

  const squeeze = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
  const fits = (text: string, wanted: string, isExact = false) => (isExact ? text === wanted : text.toLowerCase().includes(wanted.toLowerCase()));
  const textOf = (element: Element) => squeeze((element as HTMLElement).innerText ?? element.textContent);
  const isSeen = (element: Element) => element.checkVisibility({ visibilityProperty: true }) && !element.closest('[aria-hidden="true"], [inert]');
  const byId = (element: Element, attribute: string) =>
    (element.getAttribute(attribute) ?? '').split(' ').map((id) => squeeze(document.getElementById(id)?.textContent)).join(' ').trim();
  const labelOf = (element: Element) => byId(element, 'aria-labelledby') || element.getAttribute('aria-label')
    || Array.from((element as HTMLInputElement).labels ?? [], textOf).join(' ');
  const nameOf = (element: Element) => squeeze(labelOf(element) || element.getAttribute('alt') || textOf(element) || element.getAttribute('title'));
  const ROLES = [
    ['button', 'button, summary'], ['link', 'a[href]'], ['img', 'img'], ['listitem', 'li'], ['dialog', 'dialog'], ['table', 'table'], ['region', 'section'],
    ['status', 'output'], ['checkbox', '[type=checkbox]'], ['radio', '[type=radio]'], ['combobox', 'select'], ['textbox', 'textarea, input'],
  ] as const;
  const roleOf = (element: Element) => element.getAttribute('role') ?? ROLES.find(([, css]) => element.matches(css))?.[0];

  const take = (from: (Document | Element)[], step: Step): Element[] => {
    if ('nth' in step) return (from as Element[]).slice(step.nth, step.nth + 1 || undefined);
    const inside = [...new Set(from.flatMap((each) => [...each.querySelectorAll('css' in step ? step.css : '*')]))];
    if ('css' in step) return inside;
    if ('role' in step) return inside.filter((each) => roleOf(each) === step.role && isSeen(each) && (step.name === undefined || fits(nameOf(each), step.name, step.exact)));
    if ('label' in step) return inside.filter((each) => fits(squeeze(labelOf(each)), step.label, step.exact));
    const says = (each: Element) => isSeen(each) && fits(textOf(each), step.text, step.exact);
    return inside.filter((each) => says(each) && ![...each.children].some(says));
  };
  const find = (steps: Step[]) => steps.reduce<(Document | Element)[]>(take, [document]) as HTMLElement[];
  const one = async (steps: Step[]) => {
    for (const end = performance.now() + 15_000; ; await new Promise((later) => setTimeout(later, 50))) {
      const found = find(steps);
      if (found.length === 1) return found[0]!;
      if (found.length > 1 || performance.now() > end) throw new Error(`The page has ${found.length || 'nothing'} of this: ${JSON.stringify(steps)}`);
    }
  };

  const reach = async (steps: Step[], place?: Point) => {
    const found = find(steps);
    if (found.length !== 1) return `the page has ${found.length || 'nothing'} of it`;
    const [element] = found as [HTMLElement];
    if (!isSeen(element)) return 'it is not to be seen';
    if (element.matches(':disabled')) return 'it cannot be pressed';
    const where = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + (place?.x ?? width / 2), y: y + (place?.y ?? height / 2) };
    };
    const onTop = ({ x, y }: Point) => document.elementFromPoint(x, y);
    const isFree = (point: Point) => element.contains(onTop(point)) || onTop(point)?.closest('label')?.contains(element) === true;
    if (!isFree(where())) {
      element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      // It may be larger than what is seen of the page: an iPhone enlarges that for a field with small letters, and leaves it so.
      const { x, y } = where();
      const { width, height } = visualViewport!;
      if (x < 0 || y < 0 || x > width || y > height) scrollBy({ left: x - width / 2, top: y - height / 2, behavior: 'instant' });
      // A tap that comes right after that would be taken for one that stops a gliding page (`useOnePointer` in the kit). Nobody is as quick.
      await new Promise((later) => setTimeout(later, 600));
    }
    const point = where();
    return isFree(point) ? point : `${onTop(point)?.outerHTML.slice(0, 200) ?? 'the edge of the screen'} is over it`;
  };

  const give = async (field: HTMLInputElement, files: { name: string; type: string; address: string }[]) => {
    const all = new DataTransfer();
    for (const { name, type, address } of files) all.items.add(new File([await (await fetch(address)).blob()], name, { type }));
    field.files = all.files;
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
  };

  const FINGER = 7;
  /** What the finger came down on, and where. Until it is lifted, a browser tells nothing else of it. */
  let under: Element;
  let start: Point;
  /** What has asked to be told instead. A browser lets nobody capture a pointer that is made up. */
  let captor: Element | null = null;
  const { setPointerCapture, releasePointerCapture, hasPointerCapture } = Element.prototype;
  Element.prototype.setPointerCapture = function (id) {
    if (id === FINGER) captor = this;
    else setPointerCapture.call(this, id);
  };
  Element.prototype.releasePointerCapture = function (id) {
    if (id === FINGER) captor = null;
    else releasePointerCapture.call(this, id);
  };
  Element.prototype.hasPointerCapture = function (id) {
    return id === FINGER ? captor === this : hasPointerCapture.call(this, id);
  };

  const touch = (what: 'down' | 'move' | 'up', clientX: number, clientY: number) => {
    if (what === 'down') [under, start] = [document.elementFromPoint(clientX, clientY)!, { x: clientX, y: clientY }];
    const common = { bubbles: true, cancelable: true, composed: true, view: window };
    const place = { ...common, clientX, clientY };
    (captor ?? under).dispatchEvent(new PointerEvent(`pointer${what}`, {
      ...place, pointerId: FINGER, pointerType: 'touch', isPrimary: true, button: what === 'move' ? -1 : 0, buttons: what === 'up' ? 0 : 1,
    }));
    const finger = { identifier: FINGER, target: under, clientX, clientY, pageX: clientX + scrollX, pageY: clientY + scrollY };
    const touches = what === 'up' ? [] : [finger];
    const told = new Event({ down: 'touchstart', move: 'touchmove', up: 'touchend' }[what], common);
    const isHeldBack = !under.dispatchEvent(Object.assign(told, { touches, targetTouches: touches, changedTouches: [finger] }));
    const isTap = !isHeldBack && Math.hypot(clientX - start.x, clientY - start.y) < 10;
    if (what !== 'up') return;
    captor = null;
    if (!isTap) return;
    const isFree = under.dispatchEvent(new MouseEvent('mousedown', { ...place, detail: 1, buttons: 1 }));
    // A made-up press does not take the cursor along. Safari gives it to fields, and to no button.
    const field = under.closest<HTMLElement>('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable], [tabindex]');
    if (isFree && field !== document.activeElement) (field ?? (document.activeElement as HTMLElement | null))?.[field ? 'focus' : 'blur']();
    under.dispatchEvent(new MouseEvent('mouseup', { ...place, detail: 1 }));
    under.dispatchEvent(new MouseEvent('click', { ...place, detail: 1 }));
  };

  const press = (key: string) => {
    for (const type of ['keydown', 'keyup']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, composed: true }));
  };
  const write = (text: string) => void document.execCommand(text ? 'insertText' : 'delete', false, text);

  let next = '';
  const goTo = (address: string) => void (next = address);

  window.hand = { find, one, isSeen, reach, give, touch, press, goTo, write };

  const work = async (): Promise<void> => {
    await send('here');
    for (;;) {
      const order = await send('next');
      // Another page has the word now.
      if (order.status !== 200) return;
      const number = await order.text();
      try {
        const { act } = (await import(`${home}/orders/${number}.js`)) as { act: () => unknown };
        await send(`done/${number}`, JSON.stringify({ value: await act() }));
      } catch (error) {
        await send(`done/${number}`, JSON.stringify({ error: describe(error) }));
      }
      if (next) return location.assign(next);
    }
  };
  // The server is there as long as the test is. If it is gone, nobody is left to be told.
  void work().catch(() => {});
}
