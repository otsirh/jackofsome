import { useState } from 'react';

interface Props<Thing extends string> {
  /** The start of the ids of `keys`, for the `aria-describedby` of the things. */
  id: string;
  /** What the keyboard is on, as `useKeyboard` knows it. */
  on: HTMLElement | null;
  /** The tool in use. Its button has the same name in `data-tool`. */
  tool: string;
  /** What a mouse or a finger does with the tool. */
  text: string;
  /** What the button of the tool does for the keyboard. */
  button: string;
  /** What the keyboard can do with each kind of thing. */
  keys: Record<Thing, string>;
  things: readonly Thing[];
  /** The kind that the keyboard is on. */
  thing: Thing | false | null | undefined;
}

/**
 * Over a page or a picture: what can be done now. It tells about the keyboard only while the keyboard is in use.
 *
 * The press of a mouse ends that, and changes the text. With more lines or fewer, the page would move away under the mouse,
 * and the button would be let go over something else. So the text that is not shown keeps its room.
 */
export function Hint<Thing extends string>({ id, on, tool, text, button, keys, things, thing }: Props<Thing>) {
  const onButton = !thing && button !== '' && on?.dataset.tool === tool;
  const told = thing ? keys[thing] : onButton ? `${text} ${button}` : '';
  const [last, setLast] = useState(told);
  if (told && told !== last) setLast(told);

  return (
    <div className="hint">
      <p>
        <span aria-live="polite">
          {!thing && text}
          {onButton && <span> {button}</span>}
        </span>
        {/* Not said as it changes: a screen reader says it together with the thing. */}
        {thing && told}
      </p>
      <span>{told ? text : last}</span>
      {things.map((name) => <span key={name} id={`${id}-${name}`} hidden>{keys[name]}</span>)}
    </div>
  );
}
