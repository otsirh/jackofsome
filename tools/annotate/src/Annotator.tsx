import { CanvasLimitError, ReadBackError, ReadBackNotice, sizeThatFits } from '@jackofsome/image';
import {
  belongsToBrowser, belongsToField, belongsToInputMethod, bringIntoView, Button, DownloadButton, downloadBlob, hasCommandKey, hasUnsavedWork, Hint,
  historyShortcut, isFromRight, kitMessages, LINE_HEIGHT, newFileName, Notices, Outdated, plainLines, say, saysNoRoom, shortcutLetter, Status, STAYS_HERE,
  typed, typingBox, useAboveKeyboard, useExactLetters, useHistory, useKeyboard, useMessages, usePixelRatio, usePrinting, useSamePlace, useTwoClicks,
  useUnsavedGuard, useUpToDate, visiblePart, type History, type Way,
} from '@jackofsome/kit';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import css from './annotate.module.css';
import type { OpenedImage } from './AnnotateTool.tsx';
import { contrast, drawMark, drawScene, FONT, measureAgain, measureText, renderImage } from './draw.ts';
import { Icon, type IconName } from './Icon.tsx';
import { messages } from './messages.ts';
import { ARROW_KEYS, KEYS, keysFor, ShapeElement, ShapeLayer } from './ShapeLayer.tsx';
import {
  bounds, bringInside, clipTo, constrain, dragHandle, fontSize, handleAt, isArea, moveBy, moveWithin, nextStep, rectFrom, sameShapes, settle, shapeAt,
  startShape, touches, withRoom, withText, type Point, type Rect, type Shape, type StepShape, type TextShape,
} from './shapes.ts';
import { SIZES, sizesOf, sizingAfterCrop, sizingOf, type Sizing } from './sizes.ts';

const TOOLS = ['arrow', 'box', 'ellipse', 'marker', 'pen', 'text', 'step', 'hide', 'crop', 'select'] as const satisfies IconName[];
type Tool = (typeof TOOLS)[number];

const COLORS = { red: '#e0261b', yellow: '#ffd21f', green: '#1c9a4b', blue: '#1f62e0', black: '#14181b', white: '#ffffff' } as const;
type Color = keyof typeof COLORS;

/** What is seen of the image, and how large new marks are there. */
type View = Rect & Sizing;

interface Scene {
  shapes: Shape[];
  /** Null for the whole image. */
  crop: View | null;
}
const isSame = (one: Scene, other: Scene) => one.crop === other.crop && sameShapes(one.shapes, other.shapes);

/**
 * What a press on the picture has begun. It happens on release, and until then it is only shown: so nothing is left
 * behind by two fingers that make the page larger, nor by a palm.
 */
type Gesture =
  /** Away from the text that is being typed or the shape that is selected. That only finishes with it. */
  | { kind: 'away' }
  | { kind: 'place'; shape: StepShape | TextShape }
  | { kind: 'crop'; start: Point; area: Rect | null }
  | { kind: 'draw'; start: Point; shape: Shape }
  /** `shape` is what becomes of `from`. The two are the same until there is something to change. */
  | { kind: 'move'; start: Point; from: Shape; shape: Shape }
  | { kind: 'handle'; index: number; from: Shape; shape: Shape };

interface Props {
  image: OpenedImage;
  /** Another image is being dragged over the page. */
  over: boolean;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
}

export function Annotator({ image, over, onDirty, onClose }: Props) {
  const t = useMessages(messages);
  const { packing } = useMessages(kitMessages).fileList;
  const { bitmap } = image;
  // The same from one render to the next: the picture is drawn again only when what it shows changes. And turning the phone must
  // not change sizes already in use.
  const [full] = useState<View>(() => ({ x: 0, y: 0, width: bitmap.width, height: bitmap.height, ...sizingOf(bitmap, window.innerWidth - 40) }));

  const history = useHistory<Scene>({ shapes: [], crop: null });
  const scene = history.present;
  const view = scene.crop ?? full;

  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState<Color>('red');
  const [markerColor, setMarkerColor] = useState<Color>('yellow');
  const [size, setSize] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** What the current drag will add or change; not part of the scene until it ends. */
  const [preview, setPreview] = useState<Shape | null>(null);
  const [cropping, setCropping] = useState<Rect | null>(null);
  /** What a crop will leave, while the keyboard moves its edges, and the view it was started in. */
  const [cropFrame, setCropFrame] = useState<{ shape: Shape; view: Rect } | null>(null);
  const framed = cropFrame?.view === view ? cropFrame.shape : null;
  /** The text that is being typed, as it is asked for: from where the person has clicked, in the size that they have chosen. */
  const [asked, setAsked] = useState<TextShape | null>(null);
  /** A text box can say it is done twice: on a click elsewhere, and again as it leaves the page. */
  const draftClosed = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  /** As long as one corner is set and the opposite one is awaited, or the tip of an arrow: where the first one is, and with what it was set. */
  const [waiting, setWaiting] = useState<{ by: string; from: Point } | null>(null);

  /** Where the history was when the image was last asked for, to be copied or downloaded. */
  const [saved, setSaved] = useState<History<Scene>>(history);
  /** What the last file shows that the person has got. */
  const [made, setMade] = useState<{ scene: Scene; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  /** Whether the file takes so long to be made that the button has to say so. */
  const [isSlow, setIsSlow] = useState(false);
  const [problem, setProblem] = useState<'tooLarge' | 'copyFailed' | 'downloadFailed' | null>(null);
  /** The browser had no room for the image at its full size, and what was copied or downloaded is smaller. */
  const [capped, setCapped] = useState(false);
  /** What to try again once the browser lets the page read what it has drawn. */
  const [refused, setRefused] = useState<'copy' | Way | null>(null);

  /** What comes of a text. One that was there before stays where it is, until there are other words in it or it has another size. */
  const settled = (text: TextShape): TextShape => {
    const before = scene.shapes.find((shape) => shape.id === text.id);
    const isAsBefore = before?.kind === 'text' && before.text === text.text && before.size === text.size;
    return isAsBefore ? { ...before, color: text.color } : settle(text, sizesOf(text), view, measureText);
  };
  const draft = asked && settled(asked);
  /** As it will be kept: a line that has only been begun has nothing in it. */
  const kept = asked && settled({ ...asked, text: asked.text.trimEnd() });
  /** The history as if that text was done. This is what goes into a file or a copy, however far the person has got with it. */
  const now: History<Scene> = kept ? { ...history, past: [...history.past, scene], present: { ...scene, shapes: withText(scene.shapes, kept) } } : history;
  const tooLong = [...scene.shapes.filter((shape) => shape.id !== draft?.id), draft].some((shape) => shape?.kind === 'text' && !measureText(shape).isWhole);

  const dirty = hasUnsavedWork(now, saved, ({ shapes, crop }) => shapes.length === 0 && !crop, isSame);
  useUnsavedGuard(dirty, t.unsaved);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  const selected = scene.shapes.find((shape) => shape.id === selectedId) ?? null;
  const toolbar = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const available = useWidth(frame);
  const goesOn = useGoesOn(frame, available);
  const isFinger = useFinger();
  const scale = Math.min(1, available / view.width);
  const ratio = Math.min(usePixelRatio(), 1 / scale > 1 ? 1 / scale : 1);
  const width = Math.round(view.width * scale * ratio);
  const height = Math.round(view.height * scale * ratio);
  /** The pixels the canvas gets. Asked only when the size changes: for a large one, the answer takes another canvas like it. */
  const pixels = useMemo(() => sizeThatFits({ width, height }), [width, height]);

  const toolButton = () => toolbar.current!.querySelector<HTMLElement>(`[data-tool="${tool}"]`);
  const atHand = () => frame.current!.querySelector<HTMLElement>(`textarea, [data-shape="${framed?.id ?? selectedId}"]`);
  const keyboard = useKeyboard(() => atHand() ?? toolButton(), framed ?? scene);
  useSamePlace({ viewer: frame, sheets: () => [canvas.current], selected: atHand, size: String(available) });
  const onShape = Boolean(keyboard.on?.closest('[data-shape]'));
  const keysId = useId();

  // ----------------------------------------------------------------- drawing

  const lang = usePageLang();
  const fontArrived = useFont(draft?.text);
  const printing = usePrinting();
  useLayoutEffect(() => {
    const element = canvas.current!;
    // A text that is still being typed has a box of its own, which is not printed, so the text goes over the picture. All else
    // stays as it is: what is drawn at this moment, Chromium puts into a PDF stroke by stroke, and the first of them is
    // the photo, together with what is hidden.
    if (printing) {
      if (draft) drawMark(element.getContext('2d')!, draft, view);
      return;
    }
    // Only when it changes: setting the size, even to the same one, makes the browser start the canvas afresh.
    if (element.width !== pixels.width || element.height !== pixels.height) {
      element.width = pixels.width;
      element.height = pixels.height;
    }
    const context = element.getContext('2d')!;
    context.clearRect(0, 0, pixels.width, pixels.height);
    const visible = scene.shapes.filter((shape) => shape.id !== draft?.id);
    if (preview) {
      // What is changed stays between the others. What is new comes on top of them.
      const place = visible.findIndex((shape) => shape.id === preview.id);
      visible.splice(place < 0 ? visible.length : place, 1, preview);
    }
    drawScene(context, bitmap, visible, view);
    // Drawn again also when the page may read the image after all: what hides and highlights takes its colour from there.
  }, [bitmap, scene, view, preview, draft?.id, pixels, fontArrived, refused, lang, printing]);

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
    say(t.removed);
  };
  const setCrop = (crop: View | null) => {
    history.set((present) => ({ ...present, crop }));
    setSelectedId(null);
  };
  /** What a crop leaves, in whole pixels. Null if that is nothing. */
  const cropFrom = (area: Rect): Rect | null => {
    const x = Math.round(area.x);
    const y = Math.round(area.y);
    const crop = { x, y, width: Math.round(area.x + area.width) - x, height: Math.round(area.y + area.height) - y };
    return crop.width * scale < 8 || crop.height * scale < 8 ? null : crop;
  };
  /** Returns whether there was anything to crop to. */
  const cropTo = (area: Rect): boolean => {
    const crop = cropFrom(area);
    if (!crop) return false;
    setCrop({ ...crop, ...sizingAfterCrop(crop, available, view) });
    setTool('select');
    return true;
  };

  const openDraft = (shape: TextShape) => {
    draftClosed.current = false;
    setSelectedId(null);
    setAsked(shape);
  };
  /** Ends typing. Without `keep` the text is thrown away, also one that was there before. */
  const closeDraft = (keep: boolean) => {
    if (!kept || draftClosed.current) return;
    draftClosed.current = true;
    const original = scene.shapes.find((shape) => shape.id === kept.id);
    setAsked(null);
    if (!keep || !kept.text) {
      if (original) remove(kept.id);
      return;
    }
    if (!original) add(kept);
    else if (JSON.stringify(original) !== JSON.stringify(kept)) update(kept);
    setSelectedId(kept.id);
  };

  const activeColor = selected?.color ?? COLORS[tool === 'marker' ? markerColor : color];
  const chooseColor = (name: Color) => {
    const target = draft ?? selected;
    if ((target?.kind ?? tool) === 'marker') setMarkerColor(name);
    else setColor(name);
    if (asked) setAsked({ ...asked, color: COLORS[name] });
    else if (selected) update({ ...selected, color: COLORS[name] });
  };
  const chooseSize = (index: number) => {
    setSize(index);
    if (asked) setAsked(withRoom(asked, sizesOf(asked)[index]!, view, measureText));
    else if (selected) {
      const size = sizesOf(selected)[index]!;
      update(selected.kind === 'text' ? settled(withRoom(selected, size, view, measureText)) : { ...selected, size });
    }
  };

  // --------------------------------------------------------------- new ones

  /** A place on the screen as one on the picture. */
  const position = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: view.x + (clientX - box.left) / scale, y: view.y + (clientY - box.top) / scale };
  };
  const newBase = () => ({ id: crypto.randomUUID(), color: COLORS[tool === 'marker' ? markerColor : color], size: sizesOf(view)[size]!, unit: view.unit });
  const newStep = (at: Point): StepShape => ({ ...newBase(), kind: 'step', ...at, number: nextStep(scene.shapes) });
  const newText = ({ x, y }: Point): TextShape => {
    const base = newBase();
    return { ...base, kind: 'text', x, y: y - (fontSize(base) * LINE_HEIGHT) / 2, text: '' };
  };

  /** What a click or a drag does, for whoever has no mouse: in the middle of what is seen of the picture. */
  const putInView = () => {
    if (tool === 'select' || tool === 'pen') return;
    const { left, top, right, bottom } = visiblePart(canvas.current!);
    // The toolbar stays on the screen, and lies over the picture.
    const below = Math.max(top, toolbar.current!.getBoundingClientRect().bottom);
    const seen = clipTo(rectFrom(position({ clientX: left, clientY: below }), position({ clientX: right, clientY: bottom })), view);
    const middle = { x: seen.x + seen.width / 2, y: seen.y + seen.height / 2 };
    if (tool === 'text') openDraft(newText(middle));
    else if (tool === 'crop') {
      setSelectedId(null);
      const width = Math.min(view.width, Math.max(seen.width * 0.8, 40 / scale));
      const height = Math.min(view.height, Math.max(seen.height * 0.8, 40 / scale));
      const area: Shape = { id: 'frame', color: '', size: 0, unit: 0, kind: 'box', x: middle.x - width / 2, y: middle.y - height / 2, width, height };
      if (!framed) setCropFrame({ shape: bringInside(area, view, measureText), view });
    } else {
      const shape = bringInside(tool === 'step' ? newStep(middle) : startShape(newBase(), tool, middle, view, 1 / scale), view, measureText);
      add(shape);
      setSelectedId(shape.id);
    }
    keyboard.takeFocus();
  };

  // ---------------------------------------------------------------- pointer

  /** What a press begins. `reach` is how far from a shape it still means that shape. */
  const gestureAt = (point: Point, reach: number): Gesture => {
    // Clicking away from a text only finishes it.
    if (draft) return { kind: 'away' };
    if (selected && tool !== 'crop') {
      const index = handleAt(selected, point, reach);
      if (index >= 0) return { kind: 'handle', index, from: selected, shape: selected };
    }
    // While drawing, only what was just drawn can be moved, so shapes can be drawn over each other.
    const candidates = tool === 'select' || tool === 'text' ? scene.shapes : selected ? [selected] : [];
    const hit = tool === 'crop' ? null
      : tool === 'select' ? shapeAt(candidates, point, reach, measureText)
      : candidates.findLast((shape) => (tool !== 'text' || shape.kind === 'text') && touches(shape, point, reach, measureText)) ?? null;
    if (hit) return { kind: 'move', start: point, from: hit, shape: hit };

    const base = newBase();
    switch (tool) {
      case 'select': return { kind: 'away' };
      case 'crop': return { kind: 'crop', start: point, area: null };
      case 'step': return { kind: 'place', shape: newStep(point) };
      case 'text': return { kind: 'place', shape: newText(point) };
      case 'arrow': return { kind: 'draw', start: point, shape: { ...base, kind: tool, from: point, to: point } };
      case 'pen': return { kind: 'draw', start: point, shape: { ...base, kind: tool, points: [point] } };
      default: return { kind: 'draw', start: point, shape: { ...base, kind: tool, ...point, width: 0, height: 0 } };
    }
  };
  /** Forgets the press. Nothing has come of it yet. */
  const dropGesture = () => {
    gesture.current = null;
    setPreview(null);
    setCropping(null);
  };

  /** Whether it takes only a tap, or a press on something that is there already. So it is also beside a text that is being typed. */
  const scrolls = Boolean(draft) || tool === 'text' || tool === 'step' || tool === 'select';
  // Fingers need a larger target than a mouse.
  const gestureOf = (press: PointerEvent) => gestureAt(position(press), (press.pointerType === 'touch' ? 18 : 8) / scale);
  /** A click without a drag draws nothing. */
  const isTooSmall = (shape: Shape): boolean => {
    const area = bounds(shape, measureText);
    return Math.max(area.width, area.height) * scale < 5;
  };
  const { press: onPointerDown } = useTwoClicks({
    waits: () => !scrolls && tool !== 'pen' && !selected && !framed,
    isNothing: () => {
      const current = gesture.current!;
      return current.kind === 'crop' ? !current.area || !cropFrom(current.area) : current.kind === 'draw' && isTooSmall(current.shape);
    },
    onWait: (by) => {
      const current = gesture.current;
      setPreview(null);
      setCropping(null);
      setWaiting(by && current && 'start' in current ? { by, from: current.start } : null);
    },
    finger: (press) => {
      if (!scrolls) return 'draws';
      const { kind } = gestureOf(press);
      return kind === 'away' || kind === 'place' ? 'taps' : 'holds';
    },
    begin: (event) => {
      // From here on it is the pointer that takes hold of things. The keyboard would be left on another one.
      if (document.activeElement?.closest('[data-shape]')) (document.activeElement as HTMLElement).blur();
      setCropFrame(null);
      const begun = gestureOf(event);
      gesture.current = begun;
      if (begun.kind === 'move') setPreview(begun.shape);
    },
    move: (event) => {
      const current = gesture.current!;
      const point = position(event);
      if (current.kind === 'away' || current.kind === 'place') return;
      if (current.kind === 'crop') {
        current.area = clipTo(rectFrom(current.start, event.shiftKey ? constrain(current.start, point, 'square') : point), view);
        return setCropping(current.area);
      }
      if (current.kind === 'draw') {
        const { start, shape } = current;
        if (shape.kind === 'arrow') current.shape = { ...shape, to: event.shiftKey ? constrain(start, point, 'angle') : point };
        else if (shape.kind === 'pen') current.shape = { ...shape, points: [...shape.points, point] };
        else if (isArea(shape)) current.shape = { ...shape, ...rectFrom(start, event.shiftKey ? constrain(start, point, 'square') : point) };
      } else if (current.kind === 'handle') {
        current.shape = dragHandle(current.from, current.index, point, event.shiftKey);
      } else {
        const dx = point.x - current.start.x;
        const dy = point.y - current.start.y;
        if (current.shape === current.from && Math.hypot(dx, dy) * scale < 3) return;
        current.shape = moveBy(current.from, dx, dy);
      }
      setPreview(current.shape);
    },
    end: () => {
      const current = gesture.current!;
      dropGesture();
      if (current.kind === 'away') return draft ? closeDraft(true) : setSelectedId(null);
      if (current.kind === 'crop') {
        setSelectedId(null);
        if (current.area) cropTo(current.area);
        return;
      }
      const { kind, shape } = current;
      if (kind === 'place') {
        if (shape.kind === 'text') return openDraft(shape);
        add(shape);
      } else if (kind === 'draw') {
        if (isTooSmall(shape)) return setSelectedId(null);
        add(shape);
        if (shape.kind === 'pen') return setSelectedId(null);
      } else if (shape !== current.from) {
        update(shape);
      } else if (kind === 'move' && shape.kind === 'text' && (tool === 'text' || shape.id === selectedId)) {
        // With the arrow, the first click on a text selects it, to move, recolour or delete, and the next one opens it.
        return openDraft(shape);
      }
      setSelectedId(shape.id);
    },
    drop: dropGesture,
  }, { zooms: true });

  // ----------------------------------------------------------------- export

  const copy = async () => {
    setProblem(null);
    setCapped(false);
    setRefused(null);
    const result = renderImage(bitmap, now.present.shapes, view, 'clipboard');
    const picture = result.then(({ blob }) => blob);
    try {
      // Safari needs the promise itself, inside the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
      setCapped((await result).capped);
      setSaved(now);
      setCopied(true);
      say(t.copied);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      // The clipboard does not say why it was left without a picture. The picture does.
      const reason = await picture.then(() => error, (cause: unknown) => cause);
      if (reason instanceof ReadBackError) return setRefused('copy');
      console.error(reason);
      setProblem(reason instanceof CanvasLimitError ? 'tooLarge' : 'copyFailed');
    }
  };
  const isUpToDate = useUpToDate(now.present, isSame);
  const download = async (way: Way) => {
    setProblem(null);
    setCapped(false);
    setRefused(null);
    setMade(null);
    // A screenshot is ready at once, and a photo of many megapixels as a PNG in some seconds.
    const timer = setTimeout(() => setIsSlow(true), 300);
    try {
      // A photo stays a photo: as a PNG it would be many times heavier. One that is see-through comes back as a PNG all the same.
      const type = image.lossy === null ? null : image.lossy ? 'image/jpeg' : 'image/png';
      const { blob, capped } = await renderImage(bitmap, now.present.shapes, view, type, image.size);
      const name = newFileName(image.name, `-marked.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`);
      void downloadBlob(blob, name, new Uint8Array(await blob.arrayBuffer()), isUpToDate, way).then((isTaken) => {
        if (!isTaken) return;
        setSaved(now);
        setMade({ scene: now.present, key: crypto.randomUUID() });
      });
      setCapped(capped);
    } catch (error) {
      if (error instanceof ReadBackError) return setRefused(way);
      console.error(error);
      if (!saysNoRoom(error)) setProblem(error instanceof CanvasLimitError ? 'tooLarge' : 'downloadFailed');
    } finally {
      clearTimeout(timer);
      setIsSlow(false);
    }
  };

  // --------------------------------------------------------------- keyboard

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (event) => {
      // Nothing changes under a drag that is still going on.
      if (belongsToField(event) || (gesture.current && !waiting)) return;
      const step = (event.shiftKey ? 10 : 1) / scale;
      const way = ARROW_KEYS[event.key];
      const held = framed ?? selected;
      const turn = historyShortcut(event);
      if (turn) history[turn]();
      else if (hasCommandKey(event) && shortcutLetter(event) === 'c' && !window.getSelection()?.toString()) void copy();
      else if (belongsToBrowser(event)) return;
      else if (selected && (event.key === 'Delete' || event.key === 'Backspace')) remove(selected.id);
      else if (held && way) {
        const moved = moveWithin(held, { x: way.x * step, y: way.y * step }, view, measureText);
        if (framed) setCropFrame({ shape: moved, view });
        else if (moved !== held) update(moved, event.repeat);
      } else if (event.key === 'Escape') {
        if (framed) {
          setCropFrame(null);
          keyboard.takeFocus();
          // From a shape back to the toolbar. It stays selected, because its color and its size are chosen there.
        } else if (onShape) toolButton()?.focus();
        else if (!event.repeat) setSelectedId(null);
      } else return;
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
  /** What the keyboard is on, for the hint. */
  const thing = draft && keyboard.on ? 'typing' : onShape && (framed ? 'frame' : selected && keysFor(selected));

  return (
    <main className={css.editor} data-over={over || undefined}>
      <div className={`toolbar ${css.toolbar}`} role="toolbar" aria-label={image.name} ref={toolbar}>
        <div className={css.tools}>
          {TOOLS.map((name) => (
            <button
              key={name} type="button" className="btn" data-tool={name} aria-pressed={tool === name} title={t.tools[name]}
              onClick={(event) => {
                if (keyboard.asksToPut(event, tool === name)) return putInView();
                setTool(name);
                setCropFrame(null);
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
              aria-pressed={styled ? styled.size === sizesOf(styled)[index] : index === size}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseSize(index)}
            >
              <span style={{ height: `${(width * 1.3) / 16}rem` }} />
            </button>
          ))}
        </div>
        <div className={css.group}>
          <Button className="btn" aria-label={t.undo} title={t.undo} off={!history.canUndo && !waiting} onClick={() => waiting || history.undo()}><Icon name="undo" /></Button>
          <Button className="btn" aria-label={t.redo} title={t.redo} off={!history.canRedo} onClick={history.redo}><Icon name="redo" /></Button>
          <Button
            className="btn" aria-label={t.remove} title={t.remove} off={!selected && !draft}
            // Keeps a text box open until the click, which then throws the text away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (draft) closeDraft(false);
              else if (selected) remove(selected.id);
            }}
          >
            <Icon name="remove" />
          </Button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.other}</button>
          <div className={css.group}>
            <DownloadButton
              fileType={image.lossy ? 'image/jpeg' : 'image/png'} className="btn" title={t.download} off={isSlow} busy={isSlow ? packing : null}
              onClick={(way) => void download(way)}
            >
              <Icon name="download" /><span>{t.download}</span>
            </DownloadButton>
            <button
              type="button" className="btn btn-primary btn-steady" aria-label={t.copy} data-texts={`${t.copy}\n${t.copied}`}
              onClick={() => void copy()}
            >
              {/* On the button itself, NVDA reads the title out once more when the words in it change. */}
              <span className="btn-title" title={t.copy}>
                <Icon name={copied ? 'check' : 'copy'} /><span>{copied ? t.copied : t.copy}</span>
              </span>
            </button>
          </div>
        </div>
      </div>

      <Notices className={scene.crop ? `${css.messages} ${css.cropped}` : css.messages}>
        {problem && <p className="error" role="alert" ref={bringIntoView}>{t[problem]}</p>}
        {tooLong && <p className="error" role="alert" ref={bringIntoView}>{t.tooLong}</p>}
        {capped && <div className={css.notice}><Status className="notice" ref={bringIntoView}>{t.capped}</Status></div>}
        {made && <Outdated key={made.key} className={css.notice} isUpToDate={isSame(now.present, made.scene)} />}
        {refused && <div className={css.notice}><ReadBackNotice onRetry={() => void (refused === 'copy' ? copy() : download(refused))} /></div>}
        <Hint
          id={keysId} on={keyboard.on} tool={tool} text={t.hints[tool]} twoFingers={isFinger && goesOn && !scrolls && t.twoFingers}
          button={t.keys[tool === 'crop' || tool === 'select' || tool === 'pen' ? tool : 'put']} keys={t.keys} things={KEYS} thing={thing}
          next={waiting && (tool === 'arrow' ? t.target : t.opposite)[waiting.by === 'mouse' ? 'click' : 'tap']}
        />
        {scene.crop && <button type="button" className={css.link} onClick={() => setCrop(null)}>{t.uncrop}</button>}
      </Notices>

      <div className={css.stage}>
        <div className={css.frame} ref={frame}>
          <div className={`paper ${css.picture}`} data-cropping={(cropping ?? framed) ? '' : undefined} style={{ width: view.width * scale, height: view.height * scale }}>
            <canvas
              ref={canvas} role="img" aria-label={t.canvas} data-tool={tool} data-scrolls={scrolls || undefined}
              // Otherwise the browser takes focus back from a text box that has just opened.
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={onPointerDown}
            />
            <ShapeLayer
              shapes={scene.shapes} preview={preview} letters={`${lang} ${fontArrived}`} typedId={draft?.id} selectedId={preview?.id ?? selectedId}
              view={view} scale={scale} keysId={keysId} onSelect={setSelectedId} onChange={update}
              onEdit={(text) => {
                openDraft(text);
                keyboard.takeFocus();
              }}
            />
            {cropping && <div className={css.cropping} style={toScreen(cropping)} />}
            {waiting && (preview ? isTooSmall(preview) : !cropping) && <div className={css.corner} style={toScreen({ ...waiting.from, width: 0, height: 0 })} />}
            {framed && (
              <ShapeElement
                shape={framed} place={bounds(framed, measureText)} name={t.names.frame} keys="frame" selected className={css.cropping}
                view={view} scale={scale} keysId={keysId}
                onChange={(shape) => setCropFrame({ shape, view })}
                onEnter={() => {
                  setCropFrame(null);
                  if (cropTo(bounds(framed, measureText))) say(t.cropped);
                  keyboard.takeFocus();
                }}
              />
            )}
            {draft && (
              <TextBox
                key={draft.id} draft={draft} view={view} scale={scale} label={t.tools.text} describedBy={`${keysId}-typing`}
                onChange={(text) => setAsked({ ...withRoom(asked, asked.size, view, measureText), text })} onDone={() => closeDraft(true)}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function TextBox({ draft, view, scale, label, describedBy, onChange, onDone }: {
  draft: TextShape;
  view: Rect;
  scale: number;
  label: string;
  describedBy: string;
  onChange: (text: string) => void;
  onDone: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = input.current!;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);
  useAboveKeyboard(input, draft);
  const { around, input: own } = typingBox(measureText(draft), scale, isFromRight(draft.text), useExactLetters());
  return (
    <div className={css.textBox} data-draft style={{ ...around, left: (draft.x - view.x) * scale, top: (draft.y - view.y) * scale }}>
      <textarea
        ref={input} dir="auto" aria-label={label} aria-describedby={describedBy} value={draft.text}
        {...STAYS_HERE}
        style={{
          ...own, fontFamily: FONT, lineHeight: LINE_HEIGHT, color: draft.color,
          '--outline': contrast(draft.color),
        } as CSSProperties}
        {...typed(plainLines, onChange)}
        // When another window or tab comes to the front, the person fetches something from there, and goes on where the cursor is.
        onBlur={(event) => event.target !== document.activeElement && onDone()}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !belongsToInputMethod(event.nativeEvent)) event.currentTarget.blur();
        }}
      />
    </div>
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
 * Whether the picture goes on below the window when the page is at its top, so that the page has to be moved to see the rest.
 * `width` is the one for which the picture has its size.
 */
function useGoesOn(element: RefObject<HTMLElement | null>, width: number): boolean {
  const [goesOn, setGoesOn] = useState(false);
  const measure = useEffectEvent(() => {
    // For a moment the picture is still as large as in the window that was wider before. This comes again when it has its new size.
    if (element.current!.clientWidth !== width) return;
    const page = document.documentElement;
    // From the page itself: an iPhone counts the places of elements from the corner of what is seen, and not from that of the window.
    setGoesOn(element.current!.getBoundingClientRect().bottom - page.getBoundingClientRect().top > page.clientHeight);
  });
  useLayoutEffect(() => measure(), [width]);
  // It has to end with the picture. After an ordinary effect the browser may still measure once when the picture is gone.
  useLayoutEffect(() => {
    // What stands above the picture makes the page higher as well.
    const observer = new ResizeObserver(() => measure());
    observer.observe(document.body);
    const hear = () => measure();
    window.addEventListener('resize', hear);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', hear);
    };
  }, []);
  return goesOn;
}

/** Whether somebody points with a finger. On a laptop whose screen can be touched, that is known only once they do. */
function useFinger(): boolean {
  const [isFinger, setIsFinger] = useState(() => matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    if (isFinger) return;
    const hear = ({ pointerType }: PointerEvent) => pointerType === 'touch' && setIsFinger(true);
    window.addEventListener('pointerdown', hear, { capture: true });
    return () => window.removeEventListener('pointerdown', hear, { capture: true });
  }, [isFinger]);
  return isFinger;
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
    if (document.fonts.status !== 'loading') return;
    void document.fonts.ready.then(() => {
      measureAgain();
      again();
    });
  }, [typed]);
  return arrived;
}
