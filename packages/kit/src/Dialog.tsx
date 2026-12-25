import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Native modal dialog: focus trapping and Esc come from the browser. */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // `useEffect` would close it only when it is already out of the page, and then the browser does not give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      window.addEventListener('keydown', ignoreHeld, true);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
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
    </dialog>
  );
}

/** The Enter that closed a dialog may be down a little longer. It is not meant for the button that has the focus now. */
function ignoreHeld(event: KeyboardEvent) {
  if (event.repeat) event.preventDefault();
  else window.removeEventListener('keydown', ignoreHeld, true);
}
