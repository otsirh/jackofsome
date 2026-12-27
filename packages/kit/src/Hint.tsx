import { useEffect, useRef, useState, type RefObject } from 'react';
import { floatInSight } from './floatInSight.ts';
import { sightOfWork } from './visiblePart.ts';

/** For so long the hint about two fingers floats at the bottom of the window, in milliseconds. */
const AFLOAT = 6000;

interface Props<Thing extends string> {
  /** The start of the ids of `keys`, for the `aria-describedby` of the things. */
  id: string;
  /** What the keyboard is on, as `useKeyboard` knows it. */
  on: HTMLElement | null;
  /** The tool in use. Its button has the same name in `data-tool`. */
  tool: string;
  /** What a mouse or a finger does with the tool. */
  text: string;
  /** What two fingers do there, for whoever points with one and does not scroll the page with it. */
  twoFingers?: string | false;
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
export function Hint<Thing extends string>({ id, on, tool, text: own, twoFingers, button, keys, things, thing }: Props<Thing>) {
  const text = twoFingers ? `${own} ${twoFingers}` : own;
  const onButton = !thing && button !== '' && on?.dataset.tool === tool;
  const told = thing ? keys[thing] : onButton ? `${text} ${button}` : '';
  const [last, setLast] = useState(told);
  if (told && told !== last) setLast(told);
  /** What two fingers do stays together, and goes to the next line as a whole. */
  const inLines = (said: string) => {
    if (!twoFingers || !said.includes(twoFingers)) return <span>{said}</span>;
    const [before, after] = said.split(twoFingers);
    return <><span>{before}</span><span className="hint-line">{twoFingers}</span><span>{after}</span></>;
  };

  const hint = useRef<HTMLDivElement>(null);
  const [isKnown, setIsKnown] = useState(false);
  useEffect(() => {
    if (!twoFingers || isKnown) return;
    const hear = ({ touches }: TouchEvent) => touches.length > 1 && setIsKnown(true);
    window.addEventListener('touchmove', hear, { passive: true });
    return () => window.removeEventListener('touchmove', hear);
  }, [twoFingers, isKnown]);

  return (
    <>
      <div className="hint" ref={hint}>
        <p>
          <span aria-live="polite">
            {!thing && inLines(text)}
            {onButton && <span>{` ${button}`}</span>}
          </span>
          {/* Not said as it changes: a screen reader says it together with the thing. */}
          {thing && <span>{told}</span>}
        </p>
        <span>{inLines(told ? text : last)}</span>
        {things.map((name) => <span key={name} id={`${id}-${name}`} hidden>{keys[name]}</span>)}
      </div>
      {twoFingers && !isKnown && <Afloat key={tool} text={twoFingers} hint={hint} />}
    </>
  );
}

/**
 * Whoever has scrolled down and chooses a tool there does not see the hint: the toolbar goes along with them, and the hint
 * stays above the work. So for a while this floats at the bottom of the window. A screen reader has read the hint itself.
 */
function Afloat({ text, hint }: { text: string; hint: RefObject<HTMLElement | null> }) {
  const [isShown, setIsShown] = useState(false);
  useEffect(() => {
    const { top, bottom } = hint.current!.getBoundingClientRect();
    if ((top + bottom) / 2 > sightOfWork().top) return;
    setIsShown(true);
    const gone = setTimeout(() => setIsShown(false), AFLOAT);
    return () => clearTimeout(gone);
  }, [hint]);
  return isShown && <div className="notice notice-afloat hint-afloat" aria-hidden ref={floatInSight}><p>{text}</p></div>;
}
