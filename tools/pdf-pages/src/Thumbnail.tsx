import type { RenderTask } from 'pdfjs-dist';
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
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: '800px 0px' });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = holder.current!;
    if (!near) return element.replaceChildren();
    if (source.kind === 'image') {
      const image = new Image();
      image.src = source.url;
      image.alt = '';
      image.draggable = false;
      return element.replaceChildren(image);
    }
    let task: RenderTask | null = null;
    let stale = false;
    void (async () => {
      const page = await source.doc.getPage(index + 1);
      if (stale) return;
      const plain = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (SIZE * (window.devicePixelRatio || 1)) / Math.max(plain.width, plain.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      task = page.render({ canvas, viewport });
      await task.promise;
      if (!stale) element.replaceChildren(canvas);
    })().catch((error: unknown) => {
      if (!stale) console.error(error);
    });
    return () => {
      stale = true;
      task?.cancel();
    };
  }, [source, index, near]);

  return <span ref={holder} className={css.thumbnail} style={{ rotate: `${turn}deg` }} />;
}
