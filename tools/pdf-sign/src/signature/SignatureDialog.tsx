import {
  CanvasLimitError, IMAGE_PICKER, imageFailure, imageMessages, ReadBackError, ReadBackNotice, useLacking, type ImageFailure,
} from '@jackofsome/image';
import {
  belongsToBrowser, belongsToInputMethod, bringIntoView, bringMissingIntoView, builtIn, Button, Dialog, FileError, filesOf, ignoreHeldKey,
  isMistake, kitMessages, MissingNotice, Sentence, setApart, Status, STAYS_HERE, useLang, useLate, useMessages, useOnePointer, usePixelRatio,
  useSettled, useSlow, type FileFailure,
} from '@jackofsome/kit';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fontsFor, inLettersOf, loadFont, SIGNATURE_FONTS, type SignatureFont } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { fit, type View } from './fit.ts';
import {
  openPhoto, paintStrokes, signatureFromPhoto, signatureFromStrokes, signatureFromText, type Photo, type Signature, type Stroke,
} from './image.ts';
import { forgetSignature, isRemembered, loadSignature, saveSignature, watchSignature } from './store.ts';

const COLORS = { blue: '#1c3296', black: '#111418' } as const;
type Color = keyof typeof COLORS;
const MODES = ['draw', 'type', 'photo'] as const;
type Mode = (typeof MODES)[number];
/** The browser did not make a picture of the signature. Refused: it does not let the page read what it drew. */
type NotDrawn = 'refused' | 'notDrawn';
/** Why nothing comes of what was drawn or typed. */
type Refusal = 'onlyDot' | 'unseenName' | NotDrawn;

interface Props {
  /** `isKept` is whether this browser remembers it from now on. */
  onDone: (signature: Signature, isKept: boolean) => void;
  onClose: () => void;
}

export function SignatureDialog({ onDone, onClose }: Props) {
  const t = useMessages(messages);
  const { onlyTaken, notOpened, fileFailures, late } = useMessages(kitMessages);
  const problems = { ...t, failed: t.photoFailed, ...useMessages(imageMessages), browser: notOpened, ...fileFailures };
  const lacking = useLacking();
  const lang = useLang();
  const [mode, setMode] = useState<Mode>('draw');
  const id = useId();
  const [color, setColor] = useState<Color>('blue');
  const [remember, setRemember] = useState(isRemembered);
  /** The one that was in the storage is gone from there, because the person took the tick away, here or in another tab. */
  const [forgotten, setForgotten] = useState(false);
  /** There is a signature in the storage that cannot be used. Whoever expects to see it is told why it is not there. */
  const [damaged] = useState(() => isRemembered() && loadSignature() === null);
  /** The browser could not keep the signature. */
  const [notKept, setNotKept] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [name, setName] = useState('');
  const [chosenFont, setFont] = useState<SignatureFont>(SIGNATURE_FONTS[0]);
  // Rather the whole name in the other font than a letter of a third one in the middle of it.
  const fonts = fontsFor(name);
  const font = fonts.includes(chosenFont) ? chosenFont : fonts[0]!;
  const photo = usePhoto();
  /** Why nothing came of what was drawn or typed. Every press gets an answer of its own, so each has a key. */
  const [problem, setProblem] = useState<{ reason: Refusal; key: string } | null>(null);
  /** The button was pressed for a name, and the font for it may not be here yet. */
  const [waiting, setWaiting] = useState(false);
  // Mostly it is, and what is shown only for a moment flickers.
  const slow = useSettled(waiting, 400) && waiting;
  const isLate = useSlow(waiting);

  const ready = { draw: strokes.length > 0, type: name.trim() !== '', photo: photo.signature !== null }[mode];
  const place = () => {
    setWaiting(false);
    setProblem(null);
    // Enter held down would press again, and nobody could read what is said to the first press.
    ignoreHeldKey();
    const refuse = (reason: Refusal) => setProblem({ reason, key: crypto.randomUUID() });
    let signature = photo.signature;
    try {
      if (mode === 'draw') signature = signatureFromStrokes(strokes, COLORS[color]);
      if (mode === 'type') signature = signatureFromText(inLettersOf(font, name), font, COLORS[color]);
    } catch (error) {
      return refuse(whyNotDrawn(error));
    }
    if (!signature) return refuse(mode === 'draw' ? 'onlyDot' : 'unseenName');
    if (remember && !saveSignature(signature)) {
      // Pressed once more, the button places it without keeping it.
      setRemember(false);
      return setNotKept(true);
    }
    // The one that was kept before would come up instead of this one the next time.
    if (notKept && !remember) forgetSignature();
    onDone(signature, remember);
  };
  /**
   * To take the tick away is to have the signature forgotten, and that does not wait for another one to be placed: whoever
   * comes for this alone leaves by "Cancel". Without the tick nothing is deleted later on, as another tab may have kept one since.
   */
  const changeRemember = (wanted: boolean) => {
    setRemember(wanted);
    if (wanted || !isRemembered()) return;
    forgetSignature();
    setForgotten(true);
  };
  // What was forgotten in another tab is not kept again from here unless somebody asks for it.
  useEffect(() => watchSignature((kept) => {
    if (kept) return;
    setRemember(false);
    setForgotten(true);
  }), []);
  const press = () => (mode === 'type' ? setWaiting(true) : place());
  const placeName = useEffectEvent(place);
  // Both let go at once when something changes or the dialog closes. `useEffect` may leave a gap, in which the font can still arrive.
  useLayoutEffect(() => {
    if (!waiting) return;
    let isWanted = true;
    // If the font cannot be fetched, the name is drawn as the buttons show it: in a font the browser has.
    void loadFont(font).catch(() => {}).then(() => isWanted && placeName());
    // Whoever did not wait for it has closed the dialog, or gone on with something else, and wants no signature any more.
    return () => {
      isWanted = false;
    };
  }, [waiting]);
  // The press, and what was said to it, were about the signature as it was.
  useLayoutEffect(() => () => {
    setWaiting(false);
    setProblem(null);
  }, [mode, strokes, name, font, color]);

  return (
    <Dialog title={t.signatureTitle} className={css.signatureDialog} onClose={onClose}>
      {damaged && <p className={`notice ${css.damaged}`} role="alert">{t.signatureDamaged}</p>}
      <div className={css.row} role="tablist" aria-label={t.signatureTitle} onKeyDown={goAlong}>
        {MODES.map((value) => (
          <button
            key={value} id={id + value} type="button" role="tab" className="btn"
            aria-selected={mode === value} aria-controls={id} onClick={() => setMode(value)}
          >
            {t[value]}
          </button>
        ))}
      </div>

      <div id={id} className={css.signatureBody} role="tabpanel" aria-labelledby={id + mode}>
        {mode === 'draw' && <DrawPad strokes={strokes} onChange={setStrokes} color={COLORS[color]} hint={t.drawHint} />}
        {mode === 'type' && (
          <TypePad
            name={name} onName={setName} onEnter={() => ready && !waiting && press()} fonts={fonts} font={font} onFont={setFont}
            color={COLORS[color]} label={t.yourName} nameOf={t.handwriting}
          />
        )}
        {mode === 'photo' && (
          <>
            <label
              className={`paper ${css.photo}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                photo.choose(filesOf(event.dataTransfer));
              }}
            >
              {photo.signature ? <img src={photo.signature.src} alt={t.signatureItem} /> : <span>{t.choosePhoto}</span>}
              <input
                type="file" accept={IMAGE_PICKER.join()}
                onChange={(event) => {
                  photo.choose([...event.target.files!]);
                  // One that could not be read may be chosen again, and a browser says nothing if the same file is still in here.
                  event.target.value = '';
                }}
              />
            </label>
            <div className={css.besidePhoto}>
              {photo.taken && <p className="notice" role="alert"><Sentence>{onlyTaken(setApart(photo.taken), 1)}</Sentence></p>}
              {lacking(photo.lacks).map((notice) => <Status key={notice} className="notice"><Sentence>{notice}</Sentence></Status>)}
              {photo.problem === 'refused' ? <ReadBackNotice onRetry={photo.retry} />
                : photo.problem ? <p className="error" role="alert" ref={bringIntoView}>{problems[photo.problem]}</p>
                : photo.slow ? <Status className={css.muted}>{photo.isLate ? late(1) : t.opening}</Status>
                : <p className={css.muted}>{t.photoHint}</p>}
              <MissingNotice inPlace />
              <label className="dialog-check">
                <input type="checkbox" checked={photo.clean} onChange={(event) => photo.setClean(event.target.checked)} />
                <span>{t.removeBackground}</span>
              </label>
            </div>
          </>
        )}
        {mode !== 'photo' && (
          <div className={css.row}>
            {(['blue', 'black'] as const).map((value) => (
              <button key={value} type="button" className="btn" aria-pressed={color === value} onClick={() => setColor(value)}>
                <span className={css.swatch} style={{ background: COLORS[value] }} />
                <span>{t[value]}</span>
              </button>
            ))}
            {mode === 'draw' && (
              <Button className="btn" off={strokes.length === 0} onClick={() => setStrokes([])}>{t.clear}</Button>
            )}
          </div>
        )}
        {problem && (problem.reason === 'refused' ? <ReadBackNotice key={problem.key} onRetry={press} />
          : <p key={problem.key} className="error" role="alert" ref={bringIntoView}>{problems[problem.reason]}</p>)}
      </div>

      <label className="dialog-check">
        <input type="checkbox" checked={remember} onChange={(event) => changeRemember(event.target.checked)} />
        <span>{t.remember}</span>
      </label>
      {forgotten && <Status className="notice">{t.signatureForgotten}</Status>}
      {notKept && <p className="notice" role="alert" ref={bringIntoView}>{t.signatureNotKept}</p>}
      {isLate && <div className="notice" ref={bringMissingIntoView}><p className="trouble" role="alert">{builtIn[lang].slow}</p></div>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
        <Button className="btn btn-primary" off={!ready || waiting} busy={slow ? t.loadingFont : null} onClick={press}>{t.place}</Button>
      </div>
    </Dialog>
  );
}

/**
 * The arrows go from one tab to the next, as whoever listens to the page expects of tabs. The Tab key stops at each of them
 * all the same: whoever does not know of the arrows would never get past the first one, where only a mouse can draw.
 */
function goAlong(event: KeyboardEvent<HTMLElement>) {
  const step = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number | undefined>)[event.key];
  if (!step || belongsToBrowser(event)) return;
  event.preventDefault();
  const tabs = [...event.currentTarget.children] as HTMLElement[];
  const isRtl = getComputedStyle(event.currentTarget).direction === 'rtl';
  tabs.at((tabs.indexOf(event.target as HTMLElement) + (isRtl ? -step : step)) % tabs.length)!.focus();
}

function DrawPad({ strokes, onChange, color, hint }: {
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  color: string;
  hint: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null);
  const ratio = usePixelRatio();
  /** Where the strokes are shown on a pad of this size. As long as it keeps its size, nothing may move away under the hand. */
  const view = useRef<View & { width: number; height: number }>({ width: 0, height: 0, scale: 1, x: 0, y: 0 });

  const paint = () => {
    const element = canvas.current!;
    // Not `getBoundingClientRect()`: on a page that has been made larger, the dialog is shown smaller than it is laid out.
    const [width, height] = [parseFloat(getComputedStyle(element).width), parseFloat(getComputedStyle(element).height)];
    const drawn = current.current ? [...strokes, current.current] : strokes;
    if (drawn.length === 0 || width !== view.current.width || height !== view.current.height) {
      view.current = { width, height, ...fit(drawn, width, height) };
    }
    const { scale, x, y } = view.current;
    const context = element.getContext('2d')!;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    context.scale(ratio, ratio);
    context.translate(x, y);
    context.scale(scale, scale);
    paintStrokes(context, drawn, color);
  };
  useLayoutEffect(paint);
  // The pad can get another size without being rendered, and what is on the canvas would be stretched to it.
  const onResize = useEffectEvent(paint);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => onResize());
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  const point = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect();
    const { width, height, scale, x, y } = view.current;
    const [across, down] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    // The pad follows the pointer beyond its edges too. The line stops at the edge, so the signature is what the pad shows.
    return {
      x: (width * Math.min(1, Math.max(0, across)) - x) / scale,
      y: (height * Math.min(1, Math.max(0, down)) - y) / scale,
    };
  };
  const onPointerDown = useOnePointer({
    begin: (event) => {
      current.current = [point(event)];
      paint();
    },
    move: (event) => {
      const samples = event.getCoalescedEvents?.() ?? [];
      current.current!.push(...(samples.length > 0 ? samples : [event]).map(point));
      paint();
    },
    end: () => {
      onChange([...strokes, current.current!]);
      current.current = null;
    },
    drop: () => {
      current.current = null;
      paint();
    },
  });

  return (
    <div className={`paper ${css.pad}`}>
      {strokes.length === 0 && <span className={css.padHint}>{hint}</span>}
      <canvas ref={canvas} aria-label={hint} onPointerDown={onPointerDown} />
    </div>
  );
}

function TypePad({ name, onName, onEnter, fonts, font, onFont, color, label, nameOf }: {
  name: string;
  onName: (name: string) => void;
  /** As if the main button had been pressed. */
  onEnter: () => void;
  /** The ones to choose from for this name. */
  fonts: readonly SignatureFont[];
  font: SignatureFont;
  onFont: (font: SignatureFont) => void;
  color: string;
  label: string;
  /** What tells one handwriting from the others for whoever does not see them. */
  nameOf: (number: number) => string;
}) {
  useEffect(() => {
    for (const family of SIGNATURE_FONTS) void loadFont(family);
  }, []);

  return (
    <div className={css.typePad}>
      <label className="dialog-field">
        <span>{label}</span>
        <input
          {...STAYS_HERE} autoFocus value={name} maxLength={60} onChange={(event) => onName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || belongsToInputMethod(event.nativeEvent)) return;
            // With the dialog gone, the focus is back on "Signature", and the rest of this press would place another one there.
            event.preventDefault();
            // Held down since it chose this tab, it is no answer to what is there now.
            if (!event.repeat) onEnter();
          }}
        />
      </label>
      <div className={css.typed}>
        {fonts.map((family, index) => (
          <button
            key={family} type="button" className="btn" aria-pressed={font === family} aria-label={`${nameOf(index + 1)}: ${name.trim() || label}`}
            onClick={() => onFont(family)}
          >
            <span style={{ fontFamily: `"${family}"`, color }} translate={name.trim() ? 'no' : undefined}>{inLettersOf(family, name.trim() || label)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function whyNotDrawn(error: unknown): NotDrawn {
  if (error instanceof ReadBackError) return 'refused';
  console.error(error);
  return 'notDrawn';
}

function usePhoto() {
  /** What was chosen last, for as long as it has to be opened. */
  const [file, setFile] = useState<File | null>(null);
  const [opening, setOpening] = useState(false);
  // Most photos are there in a moment, and what is shown only for that long flickers.
  const slow = useSettled(opening, 400) && opening;
  const isLate = useLate(file);
  /** What was opened last. Without it, the file would have to be there still when the background is wanted back. */
  const [photo, setPhoto] = useState<Photo | null>(null);
  /** The name of the photo, if it came together with others, which are left out. The shell's own message would be behind the dialog. */
  const [taken, setTaken] = useState<string | null>(null);
  const [clean, setClean] = useState(true);
  const [signature, setSignature] = useState<Signature | null>(null);
  const [problem, setProblem] = useState<'failed' | 'browser' | 'noInk' | 'blankPhoto' | NotDrawn | ImageFailure | FileFailure | null>(null);
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    if (!file) return;
    const stop = new AbortController();
    setOpening(true);
    openPhoto(file, stop.signal).then(
      (photo) => {
        if (stop.signal.aborted) return;
        setOpening(false);
        setFile(null);
        setPhoto(photo);
      },
      (error: unknown) => {
        if (stop.signal.aborted) return;
        setOpening(false);
        if (error instanceof ReadBackError) return setProblem('refused');
        // It takes the place of nothing: the signature from the photo before it stays.
        setFile(null);
        const failure = imageFailure(error) ?? (error instanceof FileError ? error.reason : null);
        if (failure) return setProblem(failure);
        if (error instanceof CanvasLimitError) return setProblem(whyNotDrawn(error));
        console.error(error);
        setProblem(isMistake(error) ? 'browser' : 'failed');
      },
    );
    return () => stop.abort();
  }, [file, attempt]);
  useEffect(() => {
    if (!photo) return;
    try {
      const found = signatureFromPhoto(photo.pixels, clean);
      const isFound = typeof found !== 'string';
      setSignature(isFound ? found : null);
      setProblem(isFound ? null : found);
    } catch (error) {
      setProblem(whyNotDrawn(error));
    }
  }, [photo, clean, attempt]);

  const choose = (files: File[]) => {
    const [file] = files;
    if (!file) return;
    setFile(file);
    setTaken(files.length > 1 ? file.name : null);
    // It was about the photo before, and this one may have to wait for a file of the site.
    setProblem(null);
  };
  return { signature, problem, lacks: photo?.lacks, slow, isLate, taken, clean, setClean, choose, retry: () => setAttempt(attempt + 1) };
}
