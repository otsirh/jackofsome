import { useState, type ComponentProps } from 'react';

interface Props extends Omit<ComponentProps<'button'>, 'disabled' | 'onFocus' | 'onBlur'> {
  /** There is nothing to press it for at the moment, or it is still busy with what it was pressed for. */
  off: boolean;
}

/**
 * For every button that is switched off at times: when the last step is undone, or while a file is being made. From one
 * that is `disabled` the browser takes the focus away, and leaves it on nothing. Whoever has no mouse does not see any
 * more where they are, and cannot press it again when it is back on. So as long as the keyboard is on it, it only says
 * that it is off, and does nothing when it is pressed.
 *
 * After a click it lets go of the focus as ever. The space bar is for scrolling then, and must not press it once more.
 */
export function Button({ off, onClick, ...rest }: Props) {
  const [hasKeyboard, setHasKeyboard] = useState(false);
  const stays = off && hasKeyboard;
  return (
    <button
      type="button" {...rest} disabled={off && !stays} aria-disabled={stays || undefined}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && setHasKeyboard(true)}
      // When another window comes to the front, the focus is still here for this one.
      onBlur={(event) => event.currentTarget !== document.activeElement && setHasKeyboard(false)}
      onClick={off ? undefined : onClick}
    />
  );
}
