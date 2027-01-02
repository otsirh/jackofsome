import { belongsToBrowser, useMessages } from '@jackofsome/kit';
import { useMemo, type KeyboardEvent } from 'react';
import css from './annotate.module.css';
import { measureText } from './draw.ts';
import { messages } from './messages.ts';
import { bounds, clipTo, handles, inSight, isArea, moveHandle, type Point, type Rect, type Shape, type TextShape } from './shapes.ts';

export const ARROW_KEYS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

/** The texts on what the keyboard can do. Each is once on the page, with an id that ends in its name, and is said with whatever it is about. */
export const KEYS = ['arrow', 'area', 'text', 'other', 'frame', 'handle', 'typing'] as const;
type Keys = (typeof KEYS)[number];

/** In pixels of the screen. In an area smaller than this the corners would lie over one another, and it would be too small to crop to. */
const SMALLEST = 10;

interface Shown {
  /** The part of the image that is shown, and the pixels of the screen for one of it. */
  view: Rect;
  scale: number;
  /** What the ids of those texts start with. */
  keysId: string;
  /** `live` marks the follow-up steps of a key held down, which undo as a single change. */
  onChange: (shape: Shape, live: boolean) => void;
}

/**
 * To the keyboard and to a screen reader, a canvas is one picture. So over everything that is drawn on it lies an
 * element that they can go to. The pointer goes through them, to the canvas.
 */
export function ShapeLayer({ shapes, preview, letters, typedId, selectedId, onSelect, onEdit, ...shown }: Shown & {
  shapes: Shape[];
  /** What the pointer makes of one of them, for as long as it holds it. One that it is only drawing is not among them yet. */
  preview: Shape | null;
  /** Another one when a text can come out wider or narrower than before: in another language, or with a font that has arrived. */
  letters: string;
  /** The text that is open in the text box. */
  typedId: string | undefined;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onEdit: (text: TextShape) => void;
}) {
  const t = useMessages(messages);
  const nameOf = (shape: Shape): string => {
    if (shape.kind === 'text') return shape.text;
    if (shape.kind === 'step') return t.names.step(shape.number);
    return shape.kind === 'marker' || shape.kind === 'pen' || shape.kind === 'hide' ? t.names[shape.kind] : t.tools[shape.kind];
  };
  // Not with every step of a mouse that draws: to measure a text is work for the browser.
  const places = useMemo(() => shapes.map((shape) => bounds(shape, measureText)), [shapes, letters]);
  return shapes.map((placed, index) => {
    const shape = preview?.id === placed.id ? preview : placed;
    const place = shape === placed ? places[index]! : bounds(shape, measureText);
    const selected = shape.id === selectedId;
    // What was cropped away is still there, to come back with the whole image, but nobody can see it.
    if (shape.id === typedId || !(selected || inSight(place, shown.view))) return null;
    return (
      <ShapeElement
        key={shape.id} {...shown} shape={shape} place={place} name={nameOf(shape)} keys={keysFor(shape)} selected={selected}
        onSelect={() => onSelect(shape.id)}
        onEnter={shape.kind === 'text' ? () => onEdit(shape) : undefined}
      />
    );
  });
}

export function keysFor(shape: Shape): Keys {
  return isArea(shape) ? 'area' : shape.kind === 'arrow' || shape.kind === 'text' ? shape.kind : 'other';
}

/**
 * One shape. While it is selected, its corners or its ends can be gone to as well. The arrow keys that move the whole of it are
 * for the window. Only in an `application` a screen reader leaves them to the page, and does not read the next letter with them.
 */
export function ShapeElement({ shape, place, name, keys, selected, className = '', view, scale, keysId, onSelect, onEnter, onChange }: Shown & {
  shape: Shape;
  place: Rect;
  name: string;
  keys: Keys;
  selected: boolean;
  className?: string;
  onSelect?: () => void;
  onEnter?: () => void;
}) {
  const t = useMessages(messages);
  // What a mouse has left hanging over the edge must not make the page wider.
  const box = selected ? place : clipTo(place, view);
  const points = selected ? handles(shape) : [];

  const moveOne = (event: KeyboardEvent, index: number) => {
    const way = ARROW_KEYS[event.key];
    if (!way || belongsToBrowser(event)) return;
    event.preventDefault();
    // The window would move the whole shape.
    event.stopPropagation();
    const step = (event.shiftKey ? 10 : 1) / scale;
    const next = moveHandle(shape, index, { x: way.x * step, y: way.y * step }, view, SMALLEST / scale);
    if (next !== shape) onChange(next, event.repeat);
  };

  return (
    <div
      className={`${css.shape} ${className}`} data-shape={shape.id} data-outlined={(selected && points.length === 0) || undefined}
      style={{ left: (box.x - view.x) * scale, top: (box.y - view.y) * scale, width: box.width * scale, height: box.height * scale }}
      role="application" tabIndex={0} aria-label={name} aria-describedby={`${keysId}-${keys}`}
      onFocus={onSelect}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !onEnter) return;
        event.preventDefault();
        onEnter();
      }}
    >
      {points.map((point, index) => (
        <button
          key={index} type="button" className={css.handle} style={{ left: (point.x - box.x) * scale, top: (point.y - box.y) * scale }}
          aria-label={(shape.kind === 'arrow' ? t.ends : t.corners)[index]} aria-describedby={`${keysId}-handle`}
          onKeyDown={(event) => moveOne(event, index)}
        />
      ))}
    </div>
  );
}
