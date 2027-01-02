import { freeCanvas, showCanvas, usePixelRatio, useSettled } from '@jackofsome/kit';
import { draw, PageNote, seeThrough, type Drawing, type Shown } from '@jackofsome/pdf';
import { useEffect, useRef, useState } from 'react';
import type { Turn } from './engine/pages.ts';
import css from './pdf-pages.module.css';
import type { Source } from './sources.ts';

/** A small picture of the page. The box is square, so turning it does not move anything around. */
export function Thumbnail({ source, index, turn }: { source: Source; index: number; turn: Turn }) {
  const holder = useRef<HTMLSpanElement>(null);
  /** How wide the box is, in CSS pixels. 0 while it is not near the screen. */
  const [size, setSize] = useState(0);
  const near = size > 0;
  const ratio = usePixelRatio();
  // A photo has the pixels that it has, and nothing is done to it for another size or screen.
  const pixels = source.kind === 'pdf' ? size * ratio : 0;
  // The first size counts at once. After that, what is drawn stays until the window keeps still.
  const longest = useSettled(pixels, 200) || pixels;
  /** Of a PDF. A photo is read when it is opened. */
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    const element = holder.current!;
    // Of thousands of pages, only the few that are near are measured each time that the window gets another size. Some columns are
    // wider than others by a hair, and when a page before this one goes, this one is not drawn anew for that.
    const measuring = new ResizeObserver(([entry]) => {
      const { width } = entry!.contentRect;
      setSize((before) => (Math.abs(width - before) < 0.5 ? before : width));
    });
    const observer = new IntersectionObserver(([entry]) => {
      if (entry!.isIntersecting) return measuring.observe(element);
      measuring.disconnect();
      setSize(0);
    }, { rootMargin: '800px 0px' });
    observer.observe(element);
    return () => {
      observer.disconnect();
      measuring.disconnect();
    };
  }, []);

  // What is shown can be more than a full circle, so that a turn always goes the short way round.
  const [angle, setAngle] = useState<number>(turn);
  const ahead = ((((turn - angle) % 360) + 540) % 360) - 180;
  if (ahead !== 0) setAngle(angle + ahead);

  useEffect(() => {
    const element = holder.current!;
    if (!near) {
      setShown(null);
      return showCanvas(element, null);
    }
    if (source.kind === 'image') {
      const image = new Image();
      image.src = source.url;
      image.alt = '';
      image.className = 'paper';
      image.draggable = false;
      return element.replaceChildren(image);
    }
    let drawing: Drawing | null = null;
    const leaving = new AbortController();
    const { signal } = leaving;
    source.use(async ({ doc }) => {
      const page = await doc.getPage(index + 1);
      if (signal.aborted) return;
      const plain = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: longest / Math.max(plain.width, plain.height) });
      const canvas = document.createElement('canvas');
      canvas.className = 'paper';
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      seeThrough(canvas);
      // The longer side fills the box, however many pixels it has. So the page is stretched until it is drawn for another size.
      canvas.style[viewport.width > viewport.height ? 'width' : 'height'] = '100%';
      drawing = draw(page, { canvas, viewport });
      // The small picture is all that is needed of the page. What it took to draw it is let go.
      await drawing.drawn.finally(() => {
        page.cleanup();
        if (signal.aborted) freeCanvas(canvas);
      });
      if (signal.aborted) return;
      showCanvas(element, canvas);
      const whole = await drawing.whole;
      if (!signal.aborted) setShown(whole ? 'whole' : 'part');
    }, signal).catch((error: unknown) => {
      if (signal.aborted) return;
      console.error(error);
      // If there was a picture for another screen or another size, that stays.
      setShown((before) => before ?? 'nothing');
    });
    return () => {
      leaving.abort();
      drawing?.cancel();
    };
  }, [source, index, near, longest]);

  return (
    <>
      <span ref={holder} className={css.thumbnail} style={{ rotate: `${angle}deg` }} />
      {near && source.kind === 'pdf' && <PageNote shown={shown} />}
    </>
  );
}
