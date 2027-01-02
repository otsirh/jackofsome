import { useState, type ComponentProps } from 'react';
import { useProgress } from './said.tsx';

interface Props extends Omit<ComponentProps<'button'>, 'disabled' | 'onFocus' | 'onBlur'> {
  /** There is nothing to press it for at the moment, or it is still busy with what it was pressed for. */
  off: boolean;
  /**
   * What it says while it is busy, such as how far it has got, or null while it is not. It stays as wide as with its usual
   * words, or the buttons beside it would go to another row, and all that is under them would move. What is longer than
   * those stands in two lines.
   */
  busy?: string | null;
}

/**
 * For every button that is switched off at times: when the last step is undone, or while a file is being made. From one
 * that is `disabled` the browser takes the focus away, and leaves it on nothing. Whoever has no mouse does not see any
 * more where they are, and cannot press it again when it is back on. So as long as the keyboard is on it, it only says
 * that it is off, and does nothing when it is pressed.
 *
 * After a click it lets go of the focus as ever. The space bar is for scrolling then, and must not press it once more.
 */
export function Button({ off, busy, onClick, children, ...rest }: Props) {
  const [hasKeyboard, setHasKeyboard] = useState(false);
  const stays = off && hasKeyboard;
  useProgress(busy);
  return (
    <button
      type="button" {...rest} disabled={off && !stays} aria-disabled={stays || undefined}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && setHasKeyboard(true)}
      // When another window comes to the front, the focus is still here for this one.
      onBlur={(event) => event.currentTarget !== document.activeElement && setHasKeyboard(false)}
      onClick={off ? undefined : onClick}
    >
      {busy === undefined ? children : (
        <span className="btn-states">
          {/* It is still the name of the button. Of a new one with every page a screen reader would speak without end, or never. */}
          <span className="btn-words" style={{ opacity: busy === null ? undefined : 0 }}>{children}</span>
          {busy !== null && <span className="btn-busy" aria-hidden>{busy}</span>}
        </span>
      )}
    </button>
  );
}
