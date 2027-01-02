import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { floatInSight } from './floatInSight.ts';
import { onWindow } from './onWindow.ts';
import { say } from './said.tsx';
import type { Elements } from './Sentence.tsx';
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
  /** See `HintPlace`. */
  next?: string | null;
}

/**
 * Over a page or a picture: what can be done now. It tells about the keyboard only while the keyboard is in use.
 *
 * The press of a mouse ends that, and changes the text. With more lines or fewer, the page would move away under the mouse,
 * and the button would be let go over something else. So the text that is not shown keeps its room.
 */
export function Hint<Thing extends string>({ id, on, tool, text: own, twoFingers, button, keys, things, thing, next }: Props<Thing>) {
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

  const news = thing ? '' : onButton ? `${text} ${button}` : text;
  const heard = useRef(news);
  // As a whole, and not once more when the keyboard leaves the button: then the last sentence goes, and nothing has come. What the
  // keyboard does with a thing, a screen reader says together with the thing.
  useEffect(() => {
    if (news === '' || heard.current.startsWith(news)) return;
    heard.current = news;
    say(news);
  }, [news]);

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
      <HintPlace place={hint} next={next}>
        <p>
          {thing ? <span>{told}</span> : inLines(text)}
          {onButton && <span>{` ${button}`}</span>}
        </p>
        <span>{inLines(told ? text : last)}</span>
        {things.map((name) => <span key={name} id={`${id}-${name}`} hidden>{keys[name]}</span>)}
      </HintPlace>
      {twoFingers && !isKnown && <Afloat key={tool} text={twoFingers} hint={hint} />}
    </>
  );
}

interface PlaceProps {
  place?: RefObject<HTMLDivElement | null>;
  /** As long as something waits for the next press, what to do now. See `useTwoClicks`. */
  next?: string | null | undefined;
  children: Elements;
}

/**
 * Where a hint stands. What is to be done next stands there instead of it, and the hint keeps its room: this comes and goes
 * with a click, and nothing on the page may move for it.
 */
export function HintPlace({ place, next, children }: PlaceProps) {
  const own = useRef<HTMLDivElement>(null);
  const hint = place ?? own;
  const [isUnseen, setIsUnseen] = useState(false);
  // From one corner to the other somebody may have to scroll, and then the hint is out of sight.
  useLayoutEffect(() => {
    if (!next) return;
    const look = () => setIsUnseen(isAboveSight(hint.current!));
    look();
    return onWindow('scroll', look);
  }, [next, hint]);
  return (
    <>
      <div className="hint" data-next={next ? true : undefined} ref={hint}>
        {children}
        {/* A screen reader says what comes into a place that it knows already. */}
        <div className="hint-next" aria-live="polite" role={next ? 'status' : undefined}>{next}</div>
      </div>
      {next && isUnseen && <Floating text={next} />}
    </>
  );
}

const isAboveSight = (hint: HTMLElement): boolean => {
  const { top, bottom } = hint.getBoundingClientRect();
  return (top + bottom) / 2 <= sightOfWork().top;
};

/** At the bottom of the window, for whoever does not see the hint. A screen reader has read the hint itself. */
const Floating = ({ text }: { text: string }) => <div className="notice notice-afloat hint-afloat" aria-hidden ref={floatInSight}><p>{text}</p></div>;

/**
 * Whoever has scrolled down and chooses a tool there does not see the hint: the toolbar goes along with them, and the hint
 * stays above the work. So this floats there for a while.
 */
function Afloat({ text, hint }: { text: string; hint: RefObject<HTMLElement | null> }) {
  const [isShown, setIsShown] = useState(false);
  useEffect(() => {
    if (!isAboveSight(hint.current!)) return;
    setIsShown(true);
    const gone = setTimeout(() => setIsShown(false), AFLOAT);
    return () => clearTimeout(gone);
  }, [hint]);
  return isShown && <Floating text={text} />;
}
