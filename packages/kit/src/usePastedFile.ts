import { useEffect, useEffectEvent } from 'react';

/** Calls back when a file, such as a screenshot, is pasted anywhere on the page. */
export function usePastedFile(onFile: (file: File) => void): void {
  const receive = useEffectEvent(onFile);
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files[0];
      if (!file) return;
      // Text copied from Word or Excel comes with a picture of itself. In a text box it is the text that is meant.
      const field = event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea'));
      if (field && event.clipboardData?.types.includes('text/plain')) return;
      event.preventDefault();
      receive(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
}
