import { Dialog, useMessages } from '@jackofsome/kit';
import { useEffect, useRef, useState } from 'react';
import { messages } from './messages.ts';

interface Props {
  file: File;
  /** The previous attempt failed. */
  wrong: boolean;
  onPassword: (password: string) => void;
  onCancel: () => void;
}

/**
 * What was typed for a file the last time. The tools take the dialog away while they try a password,
 * and the one that comes back after a wrong password is still the same dialog to the person.
 * A password is forgotten together with its file.
 */
const attempts = new WeakMap<File, { password: string; shown: boolean }>();

export function PasswordDialog({ file, wrong, onPassword, onCancel }: Props) {
  const t = useMessages(messages);
  const last = wrong ? attempts.get(file) : undefined;
  const [shown, setShown] = useState(last?.shown ?? false);
  const input = useRef<HTMLInputElement>(null);

  // By now the dialog is open. In one that is not, Safari does not keep the place of the cursor.
  useEffect(() => {
    if (!last) return;
    const field = input.current!;
    // A `defaultValue` would write it into the markup of the page.
    field.value = last.password;
    // What can be seen is corrected, so the cursor waits at its end. What is hidden is typed all over
    // again, and that has to take its place, not add to it.
    field.setSelectionRange(last.shown ? field.value.length : 0, field.value.length);
  }, []);

  return (
    <Dialog title={t.title} onClose={onCancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const password = String(new FormData(event.currentTarget).get('password'));
          if (!password) return;
          attempts.set(file, { password, shown });
          onPassword(password);
        }}
      >
        <p className="dialog-file">{file.name}</p>
        <label className="dialog-field">
          {t.password}
          <input
            ref={input} name="password" autoFocus
            // Not only for slips of the finger: in a password field macOS allows Latin keyboards only,
            // so `парола` can be pasted there but not typed.
            type={shown ? 'text' : 'password'}
            // An Arabic page would otherwise show `secret!` as `!secret`.
            dir="auto"
            autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
            // What is pasted here is for this field. The page behind it would take a picture for another file to open.
            onPaste={(event) => event.stopPropagation()}
          />
        </label>
        <label
          className="dialog-check"
          // The focus stays in the field, and the cursor where it is. A press would take them away, and so
          // would a click on the words: a label hands it on to its box, and the focus with it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if (event.target instanceof HTMLInputElement) return;
            event.preventDefault();
            setShown(!shown);
          }}
        >
          <input type="checkbox" checked={shown} onChange={(event) => setShown(event.target.checked)} />
          {t.show}
        </label>
        {wrong && <p className="error" role="alert">{t.wrong}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>{t.cancel}</button>
          <button type="submit" className="btn btn-primary">{t.open}</button>
        </div>
      </form>
    </Dialog>
  );
}
