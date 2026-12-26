import { freeCanvas } from '@jackofsome/kit';
import { draw, PageNote, type Drawing, type Shown } from '@jackofsome/pdf';
import { useEffect, useRef, useState } from 'react';
import type { Turn } from './engine/pages.ts';
import css from './pdf-pages.module.css';
import type { Source } from './sources.ts';

/** Longest side in CSS pixels, enough to recognise a page. */
const SIZE = 200;

/** A small picture of the page. The box is square, so turning it does not move anything around. */
export function Thumbnail({ source, index, turn }: { source: Source; index: number; turn: Turn }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  /** Of a PDF. A photo is read when it is opened. */
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: '800px 0px' });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);

  // What is shown can be more than a full circle, so that a turn always goes the short way round.
  const [angle, setAngle] = useState<number>(turn);
  const ahead = ((((turn - angle) % 360) + 540) % 360) - 180;
  if (ahead !== 0) setAngle(angle + ahead);

  useEffect(() => {
    const element = holder.current!;
    if (!near) {
      setShown(null);
      return empty(element);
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
    let stale = false;
    void (async () => {
      const page = await source.doc.getPage(index + 1);
      if (stale) return;
      const plain = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (SIZE * (window.devicePixelRatio || 1)) / Math.max(plain.width, plain.height) });
      const canvas = document.createElement('canvas');
      canvas.className = 'paper';
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      drawing = draw(page, { canvas, viewport });
      // The small picture is all that is needed of the page. What it took to draw it is let go.
      await drawing.drawn.finally(() => page.cleanup());
      if (stale) return;
      element.replaceChildren(canvas);
      const whole = await drawing.whole;
      if (!stale) setShown(whole ? 'whole' : 'part');
    })().catch((error: unknown) => {
      if (stale) return;
      console.error(error);
      setShown('nothing');
    });
    return () => {
      stale = true;
      drawing?.cancel();
    };
  }, [source, index, near]);

  return (
    <>
      <span ref={holder} className={css.thumbnail} style={{ rotate: `${angle}deg` }} />
      {near && source.kind === 'pdf' && <PageNote shown={shown} />}
    </>
  );
}

function empty(element: HTMLElement): void {
  element.querySelectorAll('canvas').forEach(freeCanvas);
  element.replaceChildren();
}
