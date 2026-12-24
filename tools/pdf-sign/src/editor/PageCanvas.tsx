import { AnnotationMode, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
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
  const [near, setNear] = useState(false);

  // Only pages close to the screen hold a bitmap, so long documents stay light.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: '1000px 0px' });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = holder.current!;
    if (!near) {
      element.replaceChildren();
      return;
    }
    let task: RenderTask | null = null;
    let stale = false;
    void (async () => {
      const proxy = await doc.getPage(page + 1);
      if (stale) return;
      const ratio = window.devicePixelRatio || 1;
      const plain = proxy.getViewport({ scale });
      const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (plain.width * plain.height * ratio * ratio)));
      const viewport = proxy.getViewport({ scale: scale * ratio * fit });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      task = proxy.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS });
      await task.promise;
      // Swapped in only when finished, so zooming does not flash white.
      if (!stale) element.replaceChildren(canvas);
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
