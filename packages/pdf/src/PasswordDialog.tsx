import { Dialog, isOldChrome, later, STAYS_HERE, useMessages } from '@jackofsome/kit';
import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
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

/**
 * A browser takes a password field for the login to an account on the site, and offers to keep what was typed. Whoever
 * agrees has the password of a contract among their logins, and finds it filled in for the next file, where it is
 * wrong. `autocomplete="off"` keeps none of them from it. Chromium and Brave do not offer it for a field with this word
 * in its id: by that they know the code of a card, which is a secret too, but not the password of an account.
 */
const NO_LOGIN = 'file-verification';

export function PasswordDialog({ file, wrong, onPassword, onCancel }: Props) {
  const t = useMessages(messages);
  const last = wrong ? attempts.get(file) : undefined;
  const [shown, setShown] = useState(last?.shown ?? false);
  const input = useRef<HTMLInputElement>(null);

  // Firefox goes by no word. It offers to keep what stands in the field when that leaves the page. This runs just before.
  useLayoutEffect(() => {
    const field = input.current!;
    return () => {
      field.value = '';
    };
  }, []);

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

  const show = (next: boolean) => {
    const field = input.current!;
    const { selectionStart, selectionEnd } = field;
    setShown(next);
    // A moment after that, Chrome 109 forgets what was selected.
    if (isOldChrome()) later(0, () => document.activeElement === field && field.setSelectionRange(selectionStart, selectionEnd));
  };

  const open = (event: SyntheticEvent) => {
    event.preventDefault();
    const password = input.current!.value;
    if (!password) return;
    attempts.set(file, { password, shown });
    onPassword(password);
  };

  return (
    <Dialog title={t.title} onClose={onCancel}>
      <form
        // What Firefox has kept of an account, it fills in by itself only where the form leads to the site.
        action="about:blank"
        // A press of the button stops the form before it comes to this. But a password manager may send it without one, and
        // that would lead away from the site, to an empty page.
        onSubmit={open}
      >
        <p className="dialog-file" translate="no">{file.name}</p>
        <label className="dialog-field">
          <span>{t.password}</span>
          <input
            // The word is not in the name: with any other than this, Safari takes the Greek field for a code that comes in
            // a message.
            ref={input} name="password" id={NO_LOGIN} autoFocus
            // Not only for slips of the finger: in a password field macOS allows Latin keyboards only,
            // so `парола` can be pasted there but not typed.
            type={shown ? undefined : 'password'}
            // An Arabic page would otherwise show `secret!` as `!secret`.
            dir="auto"
            {...STAYS_HERE} autoCapitalize="off" autoCorrect="off"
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
            show(!shown);
          }}
        >
          <input type="checkbox" checked={shown} onChange={(event) => show(event.target.checked)} />
          <span>{t.show}</span>
        </label>
        {wrong && <p className="error" role="alert">{t.wrong}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>{t.cancel}</button>
          <button
            type="submit" className="btn btn-primary"
            // Enter in the field comes here as well: browsers turn it into a press of this button. The form itself is not
            // sent, because Firefox asks as soon as one is, before the page can stop it.
            onClick={open}
          >
            {t.open}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
