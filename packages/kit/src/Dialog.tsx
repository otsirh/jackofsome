import { useLayoutEffect, useRef } from 'react';
import { ignoreHeldKey } from './keys.ts';
import { openInSight } from './openInSight.ts';
import type { Elements } from './Sentence.tsx';

interface Props {
  title: string;
  /** For a look of its own. */
  className?: string;
  onClose: () => void;
  children: Elements;
}

/** Native modal dialog: focus trapping and Esc come from the browser. */
export function Dialog({ title, className = '', onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // `useEffect` would close it only when it is already out of the page, and then the browser does not give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const letGo = openInSight(dialog);
    return () => {
      letGo();
      dialog.close();
      // The Enter that closed it is not meant for the button that has the focus now.
      ignoreHeldKey();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={title}
      onCancel={(event) => {
        // A field for files fires `cancel` too, when its picker is closed without a choice, and that one bubbles up to here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
      <div className="said" aria-live="polite" data-said />
    </dialog>
  );
}
