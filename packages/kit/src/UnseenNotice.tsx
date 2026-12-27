import { forget, leadTo, startOf, useUnseen } from './bringIntoView.ts';
import { FileIcon } from './FileList.tsx';
import { floatInSight } from './floatInSight.ts';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';

/**
 * For whoever has gone on working before the answer came: what the message at the top of the page begins with, over the
 * place where they are, and a button that leads there. A screen reader has read the message itself when it came, and this
 * is not said once more.
 */
export function UnseenNotice() {
  const t = useMessages(messages);
  const [message] = useUnseen();
  if (!message) return null;
  const show = () => {
    leadTo(message);
    // From there the keyboard goes on to the buttons of the message.
    message.tabIndex = -1;
    message.focus({ preventScroll: true });
    forget(message);
  };
  return (
    <div className="notice notice-closable notice-unseen" aria-live="off" ref={floatInSight}>
      {/* Taken over each time this is rendered, once the message itself has been: it may be in another language by now. */}
      <p><span ref={(line) => void line?.replaceChildren(...partsOf(startOf(message)))} /></p>
      <div>
        <button type="button" className="btn" onClick={show}>{t.show}</button>
        <button type="button" className="file-remove" data-once title={t.close} aria-label={t.close} onClick={() => forget(message)}><FileIcon name="remove" /></button>
      </div>
    </div>
  );
}

/** The texts of a message, each in an element of its own, and the names in it still marked as what is not to be translated. */
function partsOf(message: HTMLElement): HTMLElement[] {
  const texts = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
  const parts: HTMLElement[] = [];
  while (texts.nextNode()) {
    const text = texts.currentNode;
    const isName = text.parentElement!.closest('[translate="no"]') !== null;
    const part = document.createElement(isName ? 'bdi' : 'span');
    if (isName) part.translate = false;
    part.textContent = text.textContent;
    parts.push(part);
  }
  return parts;
}
