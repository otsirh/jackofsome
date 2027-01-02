import { freeCanvas, showCanvas, usePixelRatio, watchNear } from '@jackofsome/kit';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { useEffect, useRef, useState } from 'react';
import { draw, leavingOut, type Drawing } from './draw.ts';
import { PageNote, type Shown } from './PageNote.tsx';
import { AnnotationMode } from './pdfjs.ts';

/** Phones refuse to allocate larger canvases. */
const MAX_PIXELS = 16_000_000;

interface Props {
  doc: PDFDocumentProxy;
  /** Zero-based. */
  page: number;
  /** CSS pixels for a PDF point. */
  scale: number;
  /** False leaves the form fields out, for a tool that puts real inputs on top of them. */
  fields?: boolean;
  /** What the tool shows by itself of the fields that are drawn all the same. See `leavingOut()`. */
  without?: Parameters<typeof leavingOut>[0];
  /** For the holder. The tool gives it its place and size, and stretches the canvas inside over it. */
  className?: string;
  /** Told what there is to see of the page, each time that this changes. */
  onShown?: (shown: Shown) => void;
}

/** Draws a page of an open document, and only while it is near the screen. If it cannot be shown whole, that stands on it. */
export function PageCanvas({ doc, page, scale, fields = true, without, className, onShown }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const drawn = useRef<PDFPageProxy | null>(null);
  const [near, setNear] = useState(false);
  const ratio = usePixelRatio();
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    if (shown) onShown?.(shown);
  }, [shown]);

  // Only pages close to the screen hold a bitmap, so long documents stay light.
  useEffect(() => watchNear(holder.current!, 1000, setNear), []);
  // When the document is closed, its pages go at once, and the next document has room.
  useEffect(() => {
    const element = holder.current!;
    return () => showCanvas(element, null);
  }, []);

  useEffect(() => {
    const element = holder.current!;
    if (!near) {
      showCanvas(element, null);
      setShown(null);
      // pdf.js keeps what it decoded for a page until it is told to let go.
      drawn.current?.cleanup();
      drawn.current = null;
      return;
    }
    let drawing: Drawing | null = null;
    let stale = false;
    void (async () => {
      const proxy = await doc.getPage(page + 1);
      if (stale) return;
      drawn.current = proxy;
      const plain = proxy.getViewport({ scale });
      const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (plain.width * plain.height * ratio * ratio)));
      const viewport = proxy.getViewport({ scale: scale * ratio * fit });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const annotationMode = fields ? AnnotationMode.ENABLE : AnnotationMode.ENABLE_FORMS;
      drawing = draw(proxy, { canvas, viewport, annotationMode, ...(without?.size && { operationsFilter: leavingOut(without) }) });
      await drawing.drawn.finally(() => {
        if (stale) freeCanvas(canvas);
      });
      if (stale) return;
      // Swapped in only when finished, so neither zooming nor a sharper screen makes it flash white.
      showCanvas(element, canvas);
      const whole = await drawing.whole;
      if (!stale) setShown(whole ? 'whole' : 'part');
    })().catch((error: unknown) => {
      // When another file is chosen, the document is closed a moment before its pages go, and breaks off what is being drawn.
      if (stale || doc.loadingTask.destroyed) return;
      console.error(error);
      // If it is only at this size that the page cannot be drawn, it stays as it was at the last one.
      setShown((before) => before ?? 'nothing');
    });
    return () => {
      stale = true;
      drawing?.cancel();
    };
  }, [doc, page, scale, fields, without, near, ratio]);

  return (
    <>
      <div ref={holder} className={className} />
      {near && <PageNote shown={shown} />}
    </>
  );
}
