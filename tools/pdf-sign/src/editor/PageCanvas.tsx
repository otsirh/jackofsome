import { freeCanvas } from '@handy/kit';
import { AnnotationMode, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { useEffect, useRef, useState } from 'react';
import css from '../pdf-sign.module.css';

/** Phones refuse to allocate larger canvases. */
const MAX_PIXELS = 16_000_000;

interface Props {
  doc: PDFDocumentProxy;
  /** Zero-based. */
  page: number;
  scale: number;
}

/** Draws the page itself. Form fields are left out: they are real inputs on top. */
export function PageCanvas({ doc, page, scale }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const drawn = useRef<PDFPageProxy | null>(null);
  const [near, setNear] = useState(false);

  // Only pages close to the screen hold a bitmap, so long documents stay light.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: '1000px 0px' });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);
  // When the document is closed, its pages go at once, and the next document has room.
  useEffect(() => {
    const element = holder.current!;
    return () => show(element, null);
  }, []);

  useEffect(() => {
    const element = holder.current!;
    if (!near) {
      show(element, null);
      // pdf.js keeps what it decoded for a page until it is told to let go.
      drawn.current?.cleanup();
      drawn.current = null;
      return;
    }
    let task: RenderTask | null = null;
    let stale = false;
    void (async () => {
      const proxy = await doc.getPage(page + 1);
      if (stale) return;
      drawn.current = proxy;
      const ratio = window.devicePixelRatio || 1;
      const plain = proxy.getViewport({ scale });
      const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (plain.width * plain.height * ratio * ratio)));
      const viewport = proxy.getViewport({ scale: scale * ratio * fit });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      task = proxy.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS });
      await task.promise.finally(() => {
        if (stale) freeCanvas(canvas);
      });
      // Swapped in only when finished, so zooming does not flash white.
      if (!stale) show(element, canvas);
    })().catch((error: unknown) => {
      if (!stale) console.error(error);
    });
    return () => {
      stale = true;
      task?.cancel();
    };
  }, [doc, page, scale, near]);

  return <div ref={holder} className={css.canvas} />;
}

/** Puts a canvas in the holder, or takes out the one that is there. */
function show(element: HTMLElement, canvas: HTMLCanvasElement | null): void {
  const old = element.querySelectorAll('canvas');
  element.replaceChildren(...(canvas ? [canvas] : []));
  old.forEach(freeCanvas);
}
