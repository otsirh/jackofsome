import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

// There is no page here. React asks for next to nothing of one, but for that also once a test is over.
Object.assign(globalThis, { window: new EventTarget(), document: {} });

/**
 * Runs a hook in a component that shows nothing: with the real React, and with all that it does when a component comes,
 * changes and goes. What a test has in place of the window and the document gets what React needs as well.
 */
export function runHook<Given, Result>(hook: (given: Given) => Result, given: Given) {
  Object.assign(document, { addEventListener() {} });
  Object.assign(window, { document, HTMLIFrameElement: class {} });
  const fragment = Object.assign(new EventTarget(), { nodeType: 11, ownerDocument: document });
  const root = createRoot(fragment as unknown as DocumentFragment);
  const Component = ({ given }: { given: Given }) => {
    run.now = hook(given);
    return null;
  };
  const run = {
    /** What it gave back the last time. */
    now: undefined as Result,
    /** As when the page is drawn anew with something else in it. What has changed in the hook since is heard of then too. */
    again: (given: Given) => flushSync(() => root.render(createElement(Component, { given }))),
    leave: () => flushSync(() => root.unmount()),
  };
  run.again(given);
  return run;
}
