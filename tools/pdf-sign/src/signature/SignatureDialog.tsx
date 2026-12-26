import { CutOffError, IMAGE_PICKER, imageMessages, ReadBackError, ReadBackNotice } from '@jackofsome/image';
import {
  bringIntoView, Button, Dialog, FileError, filesOf, isMistake, kitMessages, MissingNotice, takeHold, useMessages,
  type FileFailure,
} from '@jackofsome/kit';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadFont, SIGNATURE_FONTS } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { paintStrokes, signatureFromPhoto, signatureFromStrokes, signatureFromText, type Signature, type Stroke } from './image.ts';
import { isRemembered, loadSignature, saveSignature } from './store.ts';

const COLORS = { blue: '#1c3296', black: '#111418' } as const;
type Color = keyof typeof COLORS;
type Mode = 'draw' | 'type' | 'photo';

interface Props {
  onDone: (signature: Signature) => void;
  onClose: () => void;
}

export function SignatureDialog({ onDone, onClose }: Props) {
  const t = useMessages(messages);
  const { onlyTaken, notOpened, fileFailures } = useMessages(kitMessages);
  const problems = { failed: t.photoFailed, cutOff: useMessages(imageMessages).cutOff, browser: notOpened, ...fileFailures };
  const [mode, setMode] = useState<Mode>('draw');
  const [color, setColor] = useState<Color>('blue');
  const [remember, setRemember] = useState(isRemembered);
  /** There is a signature in the storage that cannot be used. Whoever expects to see it is told why it is not there. */
  const [damaged] = useState(() => isRemembered() && loadSignature() === null);
  /** The browser could not keep the signature. */
  const [notKept, setNotKept] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [name, setName] = useState('');
  const [font, setFont] = useState<string>(SIGNATURE_FONTS[0]);
  const photo = usePhoto();
  /** The browser does not let the page read the signature that it drew. */
  const [refused, setRefused] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  const ready = { draw: strokes.length > 0, type: name.trim() !== '', photo: photo.signature !== null }[mode];
  const finish = async () => {
    setRefused(false);
    let signature = photo.signature;
    try {
      if (mode === 'draw') signature = signatureFromStrokes(strokes, COLORS[color]);
      if (mode === 'type') {
        // If the font cannot be fetched, the name is drawn as the buttons show it: in a font the browser has.
        await loadFont(font).catch(() => {});
        // Whoever did not wait for it has closed the dialog, and wants no signature any more.
        if (!body.current) return;
        signature = signatureFromText(name, font, COLORS[color]);
      }
    } catch (error) {
      if (!(error instanceof ReadBackError)) throw error;
      return setRefused(true);
    }
    if (!signature) return;
    if (!saveSignature(remember ? signature : null)) {
      // Pressed once more, the button places it without keeping it.
      setRemember(false);
      return setNotKept(true);
    }
    onDone(signature);
  };

  return (
    <Dialog title={t.signatureTitle} onClose={onClose}>
      {damaged && <p className={`notice ${css.damaged}`} role="alert">{t.signatureDamaged}</p>}
      <div className={css.row} role="tablist">
        {(['draw', 'type', 'photo'] as const).map((value) => (
          <button key={value} type="button" role="tab" className="btn" aria-selected={mode === value} onClick={() => setMode(value)}>
            {t[value]}
          </button>
        ))}
      </div>

      <div className={css.signatureBody} ref={body}>
        {mode === 'draw' && <DrawPad strokes={strokes} onChange={setStrokes} color={COLORS[color]} hint={t.drawHint} />}
        {mode === 'type' && (
          <TypePad name={name} onName={setName} font={font} onFont={setFont} color={COLORS[color]} label={t.yourName} />
        )}
        {mode === 'photo' && (
          <>
            <label
              className={css.photo}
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
            {photo.taken && <p className="notice" role="alert">{onlyTaken(photo.taken, 1)}</p>}
            {photo.problem === 'refused' ? <ReadBackNotice onRetry={photo.retry} />
              : photo.problem ? <p className="error" role="alert">{problems[photo.problem]}</p>
              : <p className={css.muted}>{t.photoHint}</p>}
            <MissingNotice inPlace />
            <label className="dialog-check">
              <input type="checkbox" checked={photo.clean} onChange={(event) => photo.setClean(event.target.checked)} />
              {t.removeBackground}
            </label>
          </>
        )}
        {mode !== 'photo' && (
          <div className={css.row}>
            {(['blue', 'black'] as const).map((value) => (
              <button key={value} type="button" className="btn" aria-pressed={color === value} onClick={() => setColor(value)}>
                <span className={css.swatch} style={{ background: COLORS[value] }} />
                {t[value]}
              </button>
            ))}
            {mode === 'draw' && (
              <Button className="btn" off={strokes.length === 0} onClick={() => setStrokes([])}>{t.clear}</Button>
            )}
          </div>
        )}
        {mode !== 'photo' && refused && <ReadBackNotice onRetry={() => void finish()} />}
      </div>

      <label className="dialog-check">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        {t.remember}
      </label>
      {notKept && <p className="notice" role="alert" ref={bringIntoView}>{t.signatureNotKept}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
        <Button className="btn btn-primary" off={!ready} onClick={() => void finish()}>{t.place}</Button>
      </div>
    </Dialog>
  );
}

function DrawPad({ strokes, onChange, color, hint }: {
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  color: string;
  hint: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null);

  const paint = () => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext('2d')!;
    const ratio = window.devicePixelRatio || 1;
    element.width = element.clientWidth * ratio;
    element.height = element.clientHeight * ratio;
    context.scale(ratio, ratio);
    paintStrokes(context, current.current ? [...strokes, current.current] : strokes, color);
  };
  useLayoutEffect(paint);

  const point = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect();
    // The pad follows the pointer beyond its edges too. The line stops at the edge, so the signature is what the pad shows.
    return {
      x: Math.min(box.width, Math.max(0, event.clientX - box.left)),
      y: Math.min(box.height, Math.max(0, event.clientY - box.top)),
    };
  };
  const finish = () => {
    if (!current.current) return;
    const stroke = current.current;
    current.current = null;
    onChange([...strokes, stroke]);
  };

  return (
    <div className={css.pad}>
      {strokes.length === 0 && <span className={css.padHint}>{hint}</span>}
      <canvas
        ref={canvas}
        aria-label={hint}
        onPointerDown={(event) => {
          if (event.button !== 0 || current.current) return;
          takeHold();
          event.currentTarget.setPointerCapture(event.pointerId);
          current.current = [point(event)];
          paint();
        }}
        onPointerMove={(event) => {
          if (!current.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
          current.current.push(...(samples.length > 0 ? samples : [event.nativeEvent]).map(point));
          paint();
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  );
}

function TypePad({ name, onName, font, onFont, color, label }: {
  name: string;
  onName: (name: string) => void;
  font: string;
  onFont: (font: string) => void;
  color: string;
  label: string;
}) {
  useEffect(() => {
    for (const family of SIGNATURE_FONTS) void loadFont(family);
  }, []);

  return (
    <>
      <label className="dialog-field">
        {label}
        <input autoFocus value={name} maxLength={60} onChange={(event) => onName(event.target.value)} />
      </label>
      <div className={css.typed}>
        {SIGNATURE_FONTS.map((family) => (
          <button key={family} type="button" className="btn" aria-pressed={font === family} onClick={() => onFont(family)}>
            <span style={{ fontFamily: `"${family}"`, color }}>{name.trim() || label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function usePhoto() {
  const [file, setFile] = useState<File | null>(null);
  /** The name of the photo, if it came together with others, which are left out. The shell's own message would be behind the dialog. */
  const [taken, setTaken] = useState<string | null>(null);
  const [clean, setClean] = useState(true);
  const [signature, setSignature] = useState<Signature | null>(null);
  /** Refused: the browser does not let the page read the photo that it drew. */
  const [problem, setProblem] = useState<'failed' | 'cutOff' | 'browser' | 'refused' | FileFailure | null>(null);
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    if (!file) return;
    const stop = new AbortController();
    signatureFromPhoto(file, clean, stop.signal).then(
      (result) => {
        if (stop.signal.aborted) return;
        setSignature(result);
        setProblem(result ? null : 'failed');
      },
      (error: unknown) => {
        if (stop.signal.aborted) return;
        setSignature(null);
        if (error instanceof ReadBackError) return setProblem('refused');
        if (error instanceof CutOffError) return setProblem('cutOff');
        if (error instanceof FileError) return setProblem(error.reason);
        console.error(error);
        setProblem(isMistake(error) ? 'browser' : 'failed');
      },
    );
    return () => stop.abort();
  }, [file, clean, attempt]);

  const choose = (files: File[]) => {
    const [file] = files;
    if (!file) return;
    setFile(file);
    setTaken(files.length > 1 ? file.name : null);
    // It was about the photo before, and this one may have to wait for a file of the site.
    setProblem(null);
  };
  return { signature, problem, taken, clean, setClean, choose, retry: () => setAttempt(attempt + 1) };
}
