import { CanvasLimitError, ReadBackError, ReadBackNotice, sizeThatFits } from '@jackofsome/image';
import {
  belongsToInputMethod, bringIntoView, downloadBytes, hasCommandKey, historyShortcut, newFileName, shortcutLetter, useHistory, useMessages,
  useUnsavedGuard,
} from '@jackofsome/kit';
import {
  useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject,
} from 'react';
import css from './annotate.module.css';
import type { OpenedImage } from './AnnotateTool.tsx';
import { contrast, drawScene, FONT, measureText, renderImage } from './draw.ts';
import { Icon, type IconName } from './Icon.tsx';
import { messages } from './messages.ts';
import {
  bounds, clipTo, constrain, dragHandle, fontSize, handles, isArea, LINE_HEIGHT, moveBy, nextStep, rectFrom, shapeAt, touches,
  type Point, type Rect, type Shape, type StepShape, type TextShape,
} from './shapes.ts';

const TOOLS = ['arrow', 'box', 'ellipse', 'marker', 'pen', 'text', 'step', 'hide', 'crop', 'select'] as const satisfies IconName[];
type Tool = (typeof TOOLS)[number];

const COLORS = { red: '#e0261b', yellow: '#ffd21f', green: '#1c9a4b', blue: '#1f62e0', black: '#14181b', white: '#ffffff' } as const;
type Color = keyof typeof COLORS;

/** Stroke widths for an image 1200 pixels wide; larger images get proportionally thicker ones. */
const SIZES = [2.5, 4, 7] as const;

/** How much to multiply them by. On a small screen also enough for medium text to be readable there. */
function sizeUnit(width: number, height: number): number {
  const natural = Math.min(5, Math.max(0.6, Math.max(width, height) / 1200));
  const shownAt = Math.min(1, (window.innerWidth - 40) / width);
  return Math.max(natural, 17 / fontSize({ size: SIZES[1] }) / shownAt);
}

interface Scene {
  shapes: Shape[];
  /** Null for the whole image. */
  crop: Rect | null;
}

type Gesture =
  /** Happens on release, so that pinching to zoom does not leave a number behind. */
  | { kind: 'place'; shape: StepShape | TextShape }
  | { kind: 'draw'; start: Point; shape: Shape }
  | { kind: 'crop'; start: Point }
  /** `wasSelected`: before this press, which selects it. */
  | { kind: 'move'; start: Point; from: Shape; moved: boolean; wasSelected: boolean }
  | { kind: 'handle'; index: number; from: Shape; moved: boolean };

interface Props {
  image: OpenedImage;
  /** Another image is being dragged over the page. */
  over: boolean;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
}

export function Annotator({ image, over, onDirty, onClose }: Props) {
  const t = useMessages(messages);
  const { bitmap } = image;
  // The same from one render to the next: the picture is drawn again only when what it shows changes.
  const full = useMemo<Rect>(() => ({ x: 0, y: 0, width: bitmap.width, height: bitmap.height }), [bitmap]);
  // Fixed when the image opens: turning the phone must not change sizes already in use.
  const [unit] = useState(() => sizeUnit(bitmap.width, bitmap.height));

  const history = useHistory<Scene>({ shapes: [], crop: null });
  const scene = history.present;
  const view = scene.crop ?? full;

  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState<Color>('red');
  const [markerColor, setMarkerColor] = useState<Color>('yellow');
  const [size, setSize] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** What the current drag will add; not part of the scene until it ends. */
  const [preview, setPreview] = useState<Shape | null>(null);
  const [cropping, setCropping] = useState<Rect | null>(null);
  const [draft, setDraft] = useState<TextShape | null>(null);
  /** A text box can say it is done twice: on a click elsewhere, and again as it leaves the page. */
  const draftClosed = useRef(false);
  const gesture = useRef<Gesture | null>(null);

  const [saved, setSaved] = useState(scene);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<'tooLarge' | 'copyFailed' | 'downloadFailed' | null>(null);
  /** The browser had no room for the image at its full size, and what was copied or downloaded is smaller. */
  const [capped, setCapped] = useState(false);
  /** What to try again once the browser lets the page read what it has drawn. */
  const [refused, setRefused] = useState<'copy' | 'download' | null>(null);

  const dirty = scene !== saved || Boolean(draft?.text.trim());
  useUnsavedGuard(dirty, t.unsaved);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  const selected = scene.shapes.find((shape) => shape.id === selectedId) ?? null;
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const available = useWidth(frame);
  const scale = Math.min(1, available / view.width);
  const ratio = Math.min(window.devicePixelRatio || 1, 1 / scale > 1 ? 1 / scale : 1);
  const width = Math.round(view.width * scale * ratio);
  const height = Math.round(view.height * scale * ratio);
  /** The pixels the canvas gets. Asked only when the size changes: for a large one, the answer takes another canvas like it. */
  const pixels = useMemo(() => sizeThatFits({ width, height }), [width, height]);

  // ----------------------------------------------------------------- drawing

  const lang = usePageLang();
  const fontArrived = useFont(draft?.text);
  useLayoutEffect(() => {
    const element = canvas.current!;
    // Only when it changes: setting the size, even to the same one, makes the browser start the canvas afresh.
    if (element.width !== pixels.width || element.height !== pixels.height) {
      element.width = pixels.width;
      element.height = pixels.height;
    }
    const context = element.getContext('2d')!;
    context.clearRect(0, 0, pixels.width, pixels.height);
    const visible = scene.shapes.filter((shape) => shape.id !== draft?.id);
    drawScene(context, bitmap, preview ? [...visible, preview] : visible, view);
    // Drawn again also when the page may read the image after all: what hides and highlights takes its colour from there.
  }, [bitmap, scene, view, preview, draft?.id, pixels, fontArrived, refused, lang]);

  // ------------------------------------------------------------------ shapes

  const update = (shape: Shape, live = false) => {
    const apply = (present: Scene): Scene => ({ ...present, shapes: present.shapes.map((other) => (other.id === shape.id ? shape : other)) });
    if (live) history.replace(apply);
    else history.set(apply);
  };
  const add = (shape: Shape) => history.set((present) => ({ ...present, shapes: [...present.shapes, shape] }));
  const remove = (id: string) => {
    history.set((present) => ({ ...present, shapes: present.shapes.filter((shape) => shape.id !== id) }));
    setSelectedId(null);
  };
  const setCrop = (crop: Rect | null) => {
    history.set((present) => ({ ...present, crop }));
    setSelectedId(null);
  };

  const openDraft = (shape: TextShape) => {
    draftClosed.current = false;
    setSelectedId(null);
    setDraft(shape);
  };
  /** Ends typing. Without `keep` the text is thrown away, also one that was there before. */
  const closeDraft = (keep: boolean) => {
    if (!draft || draftClosed.current) return;
    draftClosed.current = true;
    const original = scene.shapes.find((shape) => shape.id === draft.id);
    const text = keep ? draft.text.trimEnd() : '';
    setDraft(null);
    if (text.trim() === '') {
      if (original) remove(draft.id);
      return;
    }
    const shape = { ...draft, text };
    if (!original) add(shape);
    else if (JSON.stringify(original) !== JSON.stringify(shape)) update(shape);
    setSelectedId(draft.id);
  };

  const activeColor = selected?.color ?? COLORS[tool === 'marker' ? markerColor : color];
  const chooseColor = (name: Color) => {
    const target = draft ?? selected;
    if ((target?.kind ?? tool) === 'marker') setMarkerColor(name);
    else setColor(name);
    if (draft) setDraft({ ...draft, color: COLORS[name] });
    else if (selected) update({ ...selected, color: COLORS[name] });
  };
  const chooseSize = (index: number) => {
    setSize(index);
    if (draft) setDraft({ ...draft, size: SIZES[index]! * unit });
    else if (selected) update({ ...selected, size: SIZES[index]! * unit });
  };

  // ---------------------------------------------------------------- pointer

  const position = (event: PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: view.x + (event.clientX - box.left) / scale, y: view.y + (event.clientY - box.top) / scale };
  };
  /** Fingers need a larger target than a mouse. */
  const tolerance = (event: PointerEvent) => (event.pointerType === 'touch' ? 18 : 8) / scale;

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || gesture.current) return;
    // Clicking away from a text only finishes it.
    if (draft) return closeDraft(true);
    const point = position(event);
    const reach = tolerance(event);
    const begin = (next: Gesture) => {
      gesture.current = next;
      event.currentTarget.setPointerCapture(event.pointerId);
    };

    if (selected && tool !== 'crop') {
      const index = handles(selected).findIndex((handle) => Math.hypot(handle.x - point.x, handle.y - point.y) <= reach);
      if (index >= 0) return begin({ kind: 'handle', index, from: selected, moved: false });
    }
    // While drawing, only what was just drawn can be moved, so shapes can be drawn over each other.
    const candidates = tool === 'select' || tool === 'text' ? scene.shapes : selected ? [selected] : [];
    const hit = tool === 'crop' ? null
      : tool === 'select' ? shapeAt(candidates, point, reach, measureText)
      : candidates.findLast((shape) => (tool !== 'text' || shape.kind === 'text') && touches(shape, point, reach, measureText)) ?? null;
    if (hit) {
      begin({ kind: 'move', start: point, from: hit, moved: false, wasSelected: hit.id === selectedId });
      setSelectedId(hit.id);
      return;
    }

    setSelectedId(null);
    const base = { id: crypto.randomUUID(), color: COLORS[tool === 'marker' ? markerColor : color], size: SIZES[size]! * unit };
    if (tool === 'crop') begin({ kind: 'crop', start: point });
    else if (tool === 'arrow') begin({ kind: 'draw', start: point, shape: { ...base, kind: 'arrow', from: point, to: point } });
    else if (tool === 'pen') begin({ kind: 'draw', start: point, shape: { ...base, kind: 'pen', points: [point] } });
    else if (tool === 'box' || tool === 'ellipse' || tool === 'marker' || tool === 'hide') {
      begin({ kind: 'draw', start: point, shape: { ...base, kind: tool, ...point, width: 0, height: 0 } });
    } else if (tool === 'step') {
      begin({ kind: 'place', shape: { ...base, kind: 'step', ...point, number: nextStep(scene.shapes) } });
    } else if (tool === 'text') {
      begin({ kind: 'place', shape: { ...base, kind: 'text', x: point.x, y: point.y - (fontSize(base) * LINE_HEIGHT) / 2, text: '' } });
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = gesture.current;
    if (!current || current.kind === 'place') return;
    const point = position(event);
    if (current.kind === 'crop') {
      setCropping(clipTo(rectFrom(current.start, event.shiftKey ? constrain(current.start, point, 'square') : point), view));
    } else if (current.kind === 'draw') {
      let { shape } = current;
      if (shape.kind === 'arrow') shape = { ...shape, to: event.shiftKey ? constrain(current.start, point, 'angle') : point };
      else if (shape.kind === 'pen') shape = { ...shape, points: [...shape.points, point] };
      else if (isArea(shape)) shape = { ...shape, ...rectFrom(current.start, event.shiftKey ? constrain(current.start, point, 'square') : point) };
      current.shape = shape;
      setPreview(shape);
    } else if (current.kind === 'handle') {
      update(dragHandle(current.from, current.index, point, event.shiftKey), current.moved);
      current.moved = true;
    } else {
      const dx = point.x - current.start.x;
      const dy = point.y - current.start.y;
      if (!current.moved && Math.hypot(dx, dy) * scale < 3) return;
      update(moveBy(current.from, dx, dy), current.moved);
      current.moved = true;
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = gesture.current;
    gesture.current = null;
    if (!current) return;
    if (current.kind === 'place') {
      if (current.shape.kind === 'text') return openDraft(current.shape);
      add(current.shape);
      setSelectedId(current.shape.id);
    } else if (current.kind === 'crop') {
      setCropping(null);
      const end = event.shiftKey ? constrain(current.start, position(event), 'square') : position(event);
      const area = clipTo(rectFrom(current.start, end), view);
      const x = Math.round(area.x);
      const y = Math.round(area.y);
      const crop = { x, y, width: Math.round(area.x + area.width) - x, height: Math.round(area.y + area.height) - y };
      if (crop.width * scale < 8 || crop.height * scale < 8) return;
      setCrop(crop);
      setTool('select');
    } else if (current.kind === 'draw') {
      setPreview(null);
      const { shape } = current;
      const area = bounds(shape, measureText);
      // A click without a drag draws nothing.
      if (Math.max(area.width, area.height) * scale < 5) return;
      add(shape);
      if (shape.kind !== 'pen') setSelectedId(shape.id);
    } else if (current.kind === 'move' && !current.moved && current.from.kind === 'text' && (tool === 'text' || current.wasSelected)) {
      // With the arrow, the first click on a text selects it, to move, recolour or delete, and the next one opens it.
      openDraft(current.from);
    }
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setPreview(null);
    setCropping(null);
  };

  // ----------------------------------------------------------------- export

  const copy = async () => {
    setProblem(null);
    setCapped(false);
    setRefused(null);
    const result = renderImage(bitmap, scene.shapes, view, 'image/png');
    const picture = result.then(({ blob }) => blob);
    try {
      // Safari needs the promise itself, inside the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
      setCapped((await result).capped);
      setSaved(scene);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      // The clipboard does not say why it was left without a picture. The picture does.
      const reason = await picture.then(() => error, (cause: unknown) => cause);
      if (reason instanceof ReadBackError) return setRefused('copy');
      console.error(reason);
      setProblem(reason instanceof CanvasLimitError ? 'tooLarge' : 'copyFailed');
    }
  };
  const download = async () => {
    setProblem(null);
    setCapped(false);
    setRefused(null);
    try {
      // A photo stays a photo: as a PNG it would be many times heavier. One that is see-through comes back as a PNG all the same.
      const type = ['image/jpeg', 'image/heic', 'image/heif'].includes(image.type) ? 'image/jpeg' : 'image/png';
      const { blob, capped } = await renderImage(bitmap, scene.shapes, view, type);
      downloadBytes(new Uint8Array(await blob.arrayBuffer()), newFileName(image.name, `-marked.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`), blob.type);
      setCapped(capped);
      setSaved(scene);
    } catch (error) {
      if (error instanceof ReadBackError) return setRefused('download');
      console.error(error);
      setProblem(error instanceof CanvasLimitError ? 'tooLarge' : 'downloadFailed');
    }
  };

  // --------------------------------------------------------------- keyboard

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (event) => {
      // Nothing changes under a drag that is still going on.
      if ((event.target as HTMLElement).closest('input, textarea, dialog') || gesture.current) return;
      const step = (event.shiftKey ? 10 : 1) / scale;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const arrow = arrows[event.key];
      const turn = historyShortcut(event);
      if (turn) history[turn]();
      else if (hasCommandKey(event) && shortcutLetter(event) === 'c' && !window.getSelection()?.toString()) void copy();
      // The rest of these belong to the browser, such as Alt with an arrow for going back.
      else if (event.metaKey || event.ctrlKey || event.altKey) return;
      else if (selected && (event.key === 'Delete' || event.key === 'Backspace')) remove(selected.id);
      else if (selected && arrow) update(moveBy(selected, ...arrow), event.repeat);
      else if (event.key === 'Escape') setSelectedId(null);
      else return;
      event.preventDefault();
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // ----------------------------------------------------------------- render

  const toScreen = (rect: Rect) => ({
    left: (rect.x - view.x) * scale, top: (rect.y - view.y) * scale, width: rect.width * scale, height: rect.height * scale,
  });
  const styled = draft ?? selected;
  const usesStyle = styled ? styled.kind !== 'hide' : tool !== 'hide' && tool !== 'crop' && tool !== 'select';

  return (
    <main className={css.editor} data-over={over || undefined}>
      <div className={css.toolbar} role="toolbar">
        <div className={css.tools}>
          {TOOLS.map((name) => (
            <button
              key={name} type="button" className="btn" aria-pressed={tool === name} title={t.tools[name]}
              onClick={() => {
                setTool(name);
                if (name !== 'select') setSelectedId(null);
              }}
            >
              <Icon name={name} /><span>{t.tools[name]}</span>
            </button>
          ))}
        </div>
        <div className={`${css.group} ${css.style}`} data-off={!usesStyle || undefined}>
          {(Object.keys(COLORS) as Color[]).map((name) => (
            <button
              key={name} type="button" className={css.color} title={t.colors[name]} aria-label={t.colors[name]}
              aria-pressed={(draft?.color ?? activeColor) === COLORS[name]} style={{ background: COLORS[name], color: contrast(COLORS[name]) }}
              // Keeps the text box focused while its colour changes.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseColor(name)}
            />
          ))}
          {SIZES.map((width, index) => (
            <button
              key={width} type="button" className={css.size} title={t.sizes[index]} aria-label={t.sizes[index]}
              aria-pressed={((draft ?? selected)?.size ?? SIZES[size]! * unit) === width * unit}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseSize(index)}
            >
              <span style={{ height: width * 1.3 }} />
            </button>
          ))}
        </div>
        <div className={css.group}>
          <button type="button" className="btn" aria-label={t.undo} title={t.undo} disabled={!history.canUndo} onClick={history.undo}><Icon name="undo" /></button>
          <button type="button" className="btn" aria-label={t.redo} title={t.redo} disabled={!history.canRedo} onClick={history.redo}><Icon name="redo" /></button>
          <button
            type="button" className="btn" aria-label={t.remove} title={t.remove} disabled={!selected && !draft}
            // Keeps a text box open until the click, which then throws the text away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (draft ? closeDraft(false) : selected && remove(selected.id))}
          >
            <Icon name="remove" />
          </button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.other}</button>
          <button type="button" className="btn" onClick={() => void download()}>{t.download}</button>
          <button type="button" className="btn btn-primary" aria-live="polite" onClick={() => void copy()}>{copied ? t.copied : t.copy}</button>
        </div>
      </div>

      <div className={css.messages}>
        {problem && <p className="error" role="alert" ref={bringIntoView}>{t[problem]}</p>}
        {capped && <div className={css.notice}><p className="notice" role="status" ref={bringIntoView}>{t.capped}</p></div>}
        {refused && <div className={css.notice}><ReadBackNotice onRetry={() => void (refused === 'copy' ? copy() : download())} /></div>}
        <p className={css.muted} aria-live="polite">{t.hints[tool]}</p>
        {scene.crop && <button type="button" className={css.link} onClick={() => setCrop(null)}>{t.uncrop}</button>}
      </div>

      <div className={css.stage}>
        <div className={css.frame} ref={frame}>
          <div className={css.picture} style={{ width: view.width * scale, height: view.height * scale }}>
            <canvas
              ref={canvas} role="img" aria-label={t.canvas} data-tool={tool}
              // Otherwise the browser takes focus back from a text box that has just opened.
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
              // Comes after every drag, also one whose end never arrived, which would leave the canvas deaf.
              onLostPointerCapture={onPointerCancel}
            />
            {selected && !preview && (
              <>
                {!handles(selected).length && <div className={css.outline} style={toScreen(bounds(selected, measureText))} />}
                {handles(selected).map((handle, index) => (
                  <span key={index} className={css.handle} style={{ left: (handle.x - view.x) * scale, top: (handle.y - view.y) * scale }} />
                ))}
              </>
            )}
            {cropping && <div className={css.cropping} style={toScreen(cropping)} />}
            {draft && (
              <TextBox
                key={draft.id} draft={draft} scale={scale} style={toScreen(bounds(draft, measureText))} label={t.tools.text}
                onChange={(text) => setDraft({ ...draft, text })} onDone={() => closeDraft(true)}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function TextBox({ draft, scale, style, label, onChange, onDone }: {
  draft: TextShape;
  scale: number;
  style: { left: number; top: number; width: number; height: number };
  label: string;
  onChange: (text: string) => void;
  onDone: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = input.current!;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);
  const size = fontSize(draft) * scale;
  return (
    <textarea
      ref={input} className={css.textBox} aria-label={label} value={draft.text} spellCheck={false} wrap="off"
      style={{
        ...style, width: style.width + size, fontFamily: FONT, fontSize: size, lineHeight: LINE_HEIGHT, color: draft.color,
        WebkitTextStroke: `${size * 0.16}px ${contrast(draft.color)}`,
      }}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !belongsToInputMethod(event.nativeEvent)) event.currentTarget.blur();
      }}
    />
  );
}

function useWidth(element: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(800);
  useLayoutEffect(() => {
    const measure = () => setWidth(element.current!.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element.current!);
    measure();
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/**
 * The language of the page, on which the letters of a text depend (see `inPage`). It is not always the one from the menu:
 * the page gets that only after the picture is drawn, and a browser that translates the page puts its own there.
 */
function usePageLang(): string {
  return useSyncExternalStore(onPageLang, () => document.documentElement.lang);
}
function onPageLang(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['lang'] });
  return () => observer.disconnect();
}

/**
 * A canvas does not wait for web fonts, so it is drawn again once they are here. The font comes in pieces, and a browser
 * fetches the one with Қ only when such a letter is typed. What this returns changes when a piece has come.
 */
function useFont(typed: string | undefined): number {
  const [arrived, again] = useReducer((times: number) => times + 1, 0);
  useLayoutEffect(() => {
    // The text is already measured, and so the browser has begun to fetch what it needs for it.
    if (document.fonts.status === 'loading') void document.fonts.ready.then(again);
  }, [typed]);
  return arrived;
}
