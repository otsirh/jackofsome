import { Component, createRef, memo } from 'react';
import { isAtWork, useHeld } from './atWork.ts';
import { glideOn } from './bringIntoView.ts';
import type { Elements } from './Sentence.tsx';

interface Props {
  className?: string;
  children: Elements;
}

/**
 * The place above the work where a tool says what has come of something. What comes and goes here does not take the work
 * away from the person:
 *
 * - As long as the mouse, a pen or a finger is down, everything here stays as it is. What has come meanwhile is shown then.
 * - The work keeps its place on the screen, and the page is scrolled by as much as there is more or less above it. A page that
 *   is all in the window gets longer for that. Only for whoever is at the very top and waits for an answer the work makes room.
 *
 * What stays as it is knows only the work of that time. A press on one of its buttons lets go of all that is held before
 * the button hears of it (`watchHands()`). What acts by itself has to wait until nothing is held, as `Trouble` does.
 */
export function Notices({ className, children }: Props) {
  const held = useHeld();
  return <Place className={className} held={held}><Kept held={held}>{children}</Kept></Place>;
}

/** For what is said elsewhere above the work, such as in a toolbar: it stays as it is for as long as a pointer is down. */
export const Still = ({ children }: { children: Elements }) => <Kept held={useHeld()}>{children}</Kept>;

const Kept = memo(({ children }: { held: boolean; children: Elements }) => children, (_, { held }) => held);

/** By so many pixels the page goes on below its end. */
const lengthenPage = (by: number): void => document.body.style.setProperty('--beyond', `${Math.max(0, by)}px`);
const beyondEnd = (): number => parseFloat(document.body.style.getPropertyValue('--beyond')) || 0;

interface Beginning {
  onScreen: number;
  onPage: number;
}

/** Makes up for all that changes above the work. Only a class hears of a change before it is on the page. */
class Place extends Component<Props & { held: boolean }, object, Beginning> {
  private readonly region = createRef<HTMLDivElement>();
  private frame = 0;

  /** Where the work begins now. */
  private beginning(): Beginning {
    const { bottom } = this.region.current!.getBoundingClientRect();
    return { onScreen: bottom, onPage: bottom + window.scrollY };
  }

  getSnapshotBeforeUpdate() {
    return this.beginning();
  }

  componentDidUpdate(_: object, __: object, was: Beginning) {
    this.hold(was);
    // From here on anew, or the next frame would make up for the same once more, and take back what has been scrolled meanwhile.
    cancelAnimationFrame(this.frame);
    if (this.props.held) this.watch();
  }

  componentWillUnmount() {
    cancelAnimationFrame(this.frame);
    lengthenPage(0);
  }

  /** Not everything that changes is rendered: a font arrives, and makes a line longer. */
  private watch() {
    const was = this.beginning();
    this.frame = requestAnimationFrame(() => {
      this.hold(was);
      this.watch();
    });
  }

  private hold(was: Beginning) {
    // If the work begins elsewhere only on the screen, the page was scrolled. The browser does that itself when a page gets
    // shorter, or when there is another one in its place.
    if (Math.abs(this.beginning().onPage - was.onPage) < 0.5) return;
    const region = this.region.current!;
    const beyond = beyondEnd();
    Object.assign(region.style, { alignContent: '', minHeight: '' });
    lengthenPage(0);
    if (isAtWork() || window.scrollY > 0) {
      const { scrollHeight, clientHeight } = document.documentElement;
      const now = this.beginning();
      const more = now.onScreen - was.onScreen;
      // For what is above the work and for nothing else: whoever was at the end of a long page would see an empty one.
      const most = beyond + now.onPage - was.onPage;
      lengthenPage(Math.min(most, more - (scrollHeight - clientHeight - window.scrollY)));
      // Mostly the browser has made up for it by itself, and a page that is on its way somewhere would stop for nothing.
      if (more !== 0) window.scrollBy({ top: more, behavior: 'instant' });
    }
    // Beyond its top the page cannot be scrolled. What is lacking there stays empty, until something else is said.
    const lacking = was.onScreen - this.beginning().onScreen;
    if (isAtWork() && lacking > 0.5) Object.assign(region.style, { alignContent: 'start', minHeight: `${region.offsetHeight + lacking}px` });
    glideOn();
  }

  render() {
    return <div ref={this.region} className={`notices ${this.props.className ?? ''}`}>{this.props.children}</div>;
  }
}
