import { baseName, downloadBytes, useHistory, useMessages, useUnsavedGuard } from '@handy/kit';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { findBlanks, snapToBlank, type Blank } from '../engine/blanks.ts';
import type { OpenedPdf } from '../engine/open.ts';
import { BASELINE, LINE_HEIGHT } from '../engine/text.ts';
import type { ButtonWidget, FieldValues, Item, Rect, TextItem, Widget } from '../engine/types.ts';
import { DOCUMENT_FONT, documentFontBytes, loadFont } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import type { Signature } from '../signature/image.ts';
import { SignatureDialog } from '../signature/SignatureDialog.tsx';
import { loadSignature, saveSignature } from '../signature/store.ts';
import { FormField } from './FormField.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { PageCanvas } from './PageCanvas.tsx';
import { PlacedItem, type ItemChange } from './PlacedItem.tsx';
import { TextDraft } from './TextDraft.tsx';

const TOOLS = ['select', 'text', 'check', 'cross', 'date'] as const satisfies IconName[];
type Tool = (typeof TOOLS)[number];

/** CSS pixels per PDF point at 100%. */
const ACTUAL_SIZE = 96 / 72;
const MARK_SIZE = 14;
const SIGNATURE_WIDTH = 150;

/** Where a signature should go: into a signature field, or wherever the user is looking. */
type SignTarget = { page: number; rect: Rect } | null;

export function Editor({ pdf, onClose }: { pdf: OpenedPdf; onClose: () => void }) {
  const t = useMessages(messages);
  const hasFields = useMemo(() => pdf.widgets.some((widget) => !widget.readOnly && widget.kind !== 'signature'), [pdf]);
  const [tool, setTool] = useState<Tool>(hasFields ? 'select' : 'text');

  const items = useHistory<Item[]>([]);
  const [changes, setChanges] = useState<FieldValues>({});
  const [draft, setDraft] = useState<TextItem | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [textSize, setTextSize] = useState(12);

  const [signature, setSignature] = useState<Signature | null>(loadSignature);
  const [signing, setSigning] = useState<{ target: SignTarget } | null>(null);

  const [saved, setSaved] = useState<{ items: Item[]; changes: FieldValues }>({ items: items.present, changes });
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const dirty = items.present !== saved.items || changes !== saved.changes || Boolean(draft?.text.trim());
  useUnsavedGuard(dirty, t.unsaved);
  useEffect(() => void loadFont(DOCUMENT_FONT), []);

  const blanks = useBlanks(pdf);

  const viewer = useRef<HTMLDivElement>(null);
  const pageElements = useRef<(HTMLDivElement | null)[]>([]);
  const { scale, zoomBy, zoomFit } = useZoom(viewer, pdf);

  // ------------------------------------------------------------------ items

  const add = (item: Item) => {
    items.set((present) => [...present, item]);
    setSelected(item.id);
  };
  const remove = (id: string) => {
    items.set((present) => present.filter((item) => item.id !== id));
    setSelected(null);
  };
  const change = (id: string, patch: ItemChange, live: boolean) => {
    const apply = (present: Item[]) => present.map((item) => (item.id === id ? ({ ...item, ...patch } as Item) : item));
    if (live) items.replace(apply);
    else items.set(apply);
    if (patch.size && items.present.find((item) => item.id === id)?.kind === 'text') setTextSize(patch.size);
  };

  const commitDraft = () => {
    if (!draft) return;
    const original = items.present.find((item) => item.id === draft.id);
    const empty = draft.text.trim() === '';
    setDraft(null);
    if (empty && original) remove(draft.id);
    else if (!empty && !original) items.set((present) => [...present, draft]);
    else if (!empty && original?.kind === 'text' && (original.text !== draft.text || original.size !== draft.size)) {
      items.set((present) => present.map((item) => (item.id === draft.id ? draft : item)));
    }
  };

  const clickPage = (event: MouseEvent<HTMLDivElement>, page: number) => {
    if (event.target !== event.currentTarget) return;
    if (tool === 'select') return setSelected(null);
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / scale;
    const y = (event.clientY - box.top) / scale;
    const id = crypto.randomUUID();
    if (tool === 'check' || tool === 'cross') {
      add({ id, page, kind: 'mark', mark: tool, x: x - MARK_SIZE / 2, y: y - MARK_SIZE / 2, size: MARK_SIZE });
      return;
    }
    const line = snapToBlank(blanks.current[page] ?? [], x, y);
    // On a printed line, no larger than the form's own text, so it fits the gap.
    const size = line ? Math.min(textSize, Math.max(5, Math.round(line.size))) : textSize;
    // Elsewhere the click marks the middle of the letters.
    const baseline = line ? line.baseline : y + 0.3 * size;
    const item: TextItem = { id, page, kind: 'text', x: line?.x ?? x, y: baseline - BASELINE * size, size, text: '' };
    if (tool === 'date') add({ ...item, text: today() });
    else {
      setSelected(null);
      setDraft(item);
    }
  };

  // -------------------------------------------------------------- signature

  const placeSignature = (image: Signature, target: SignTarget) => {
    const ratio = image.height / image.width;
    const id = crypto.randomUUID();
    if (target) {
      const { rect, page } = target;
      const width = Math.min(rect.width, rect.height / ratio);
      const height = width * ratio;
      add({
        id, page, kind: 'image', src: image.src, width, height,
        x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2,
      });
    } else {
      const { page, x, y } = visibleCenter(viewer.current!, pageElements.current, scale);
      const info = pdf.pages[page]!;
      const width = Math.min(SIGNATURE_WIDTH, info.width * 0.5, 90 / ratio);
      const height = width * ratio;
      add({
        id, page, kind: 'image', src: image.src, width, height,
        x: clamp(x - width / 2, 0, info.width - width), y: clamp(y - height / 2, 0, info.height - height),
      });
    }
    setTool('select');
  };
  const sign = (target: SignTarget) => {
    if (signature) placeSignature(signature, target);
    else setSigning({ target });
  };

  // ----------------------------------------------------------------- export

  const download = async () => {
    const current = { items: items.present, changes };
    setExporting(true);
    setProblem(null);
    try {
      // Loaded on demand: opening and filling a file does not need the PDF writer.
      const { exportPdf, UnsupportedCharactersError } = await import('../engine/export.ts');
      try {
        const bytes = await exportPdf({ ...pdf, ...current, font: await documentFontBytes() });
        const suffix = current.items.some((item) => item.kind === 'image') ? 'signed' : 'filled';
        downloadBytes(bytes, `${baseName(pdf.fileName)}-${suffix}.pdf`, 'application/pdf');
        setSaved(current);
      } catch (error) {
        if (!(error instanceof UnsupportedCharactersError)) throw error;
        setProblem(t.unsupported(error.characters.join(' ')));
      }
    } catch (error) {
      console.error(error);
      setProblem(t.exportFailed);
    } finally {
      setExporting(false);
    }
  };

  // -------------------------------------------------------------- shortcuts

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, dialog')) return;
      if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) items.redo();
        else items.undo();
      } else if (event.key === 'Escape') {
        setSelected(null);
        setTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [items.redo, items.undo]);

  // ----------------------------------------------------------------- render

  const buttonsById = useMemo(
    () => new Map(pdf.widgets.flatMap((widget): [string, ButtonWidget][] =>
      widget.kind === 'checkbox' || widget.kind === 'radio' ? [[widget.id, widget]] : [])),
    [pdf],
  );
  const setField = (field: string, value: string | string[]) => setChanges((current) => ({ ...current, [field]: value }));
  const renderField = (widget: Widget) => {
    // A field that is already digitally signed shows that signature; leave it be.
    if (widget.kind === 'signature' && (pdf.digitallySigned || items.present.some((item) => covers(item, widget)))) return null;
    const value = changes[widget.field] ?? pdf.values[widget.field] ?? '';
    return (
      <FormField
        key={widget.id}
        widget={widget}
        value={value}
        chosen={typeof value === 'string' ? buttonsById.get(value) : undefined}
        scale={scale}
        onChange={(next) => setField(widget.field, next)}
        onSign={() => sign({ page: widget.page, rect: widget.rect })}
      />
    );
  };

  const hint = tool === 'select' && hasFields && items.present.length === 0 ? t.hints.fields : t.hints[tool];

  return (
    <div className={css.editor}>
      <div className={css.toolbar} role="toolbar" aria-label={pdf.fileName}>
        <div className={css.group}>
          {TOOLS.map((name) => (
            <button key={name} type="button" className="btn" aria-pressed={tool === name} title={t[name]} onClick={() => setTool(name)}>
              <Icon name={name} /><span className={css.toolLabel}>{t[name]}</span>
            </button>
          ))}
          <button type="button" className="btn" title={t.sign} onClick={() => sign(null)}>
            <Icon name="sign" /><span className={css.toolLabelKeep}>{t.sign}</span>
          </button>
          {signature && (
            <button type="button" className="btn" aria-label={t.changeSignature} title={t.changeSignature} onClick={() => setSigning({ target: null })}><Icon name="edit" /></button>
          )}
        </div>
        <div className={css.group}>
          <button type="button" className="btn" aria-label={t.undo} title={t.undo} disabled={!items.canUndo} onClick={items.undo}><Icon name="undo" /></button>
          <button type="button" className="btn" aria-label={t.redo} title={t.redo} disabled={!items.canRedo} onClick={items.redo}><Icon name="redo" /></button>
        </div>
        <div className={css.group}>
          <button type="button" className="btn" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomBy(1 / 1.2)}><Icon name="minus" /></button>
          <button type="button" className={css.zoom} title={t.zoomFit} onClick={zoomFit}>{Math.round((scale / ACTUAL_SIZE) * 100)}%</button>
          <button type="button" className="btn" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomBy(1.2)}><Icon name="plus" /></button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.otherFile}</button>
          <button type="button" className="btn btn-primary" disabled={exporting} onClick={() => void download()}>
            <Icon name="download" />{exporting ? t.preparing : t.download}
          </button>
        </div>
      </div>

      <div className={css.messages}>
        {problem && <p className="error" role="alert">{problem}</p>}
        {pdf.digitallySigned && <p className="notice">{t.digitallySigned}</p>}
        {pdf.password && <p className="notice">{t.unlocked}</p>}
        {pdf.hasCalculations && <p className="notice">{t.calculations}</p>}
        <p className={css.hint} aria-live="polite">{hint}</p>
      </div>

      <div className={css.viewer} ref={viewer}>
        {pdf.pages.map((info, page) => (
          <div
            key={page}
            ref={(element) => void (pageElements.current[page] = element)}
            className={css.page}
            role="region"
            aria-label={t.page(page + 1)}
            style={{ width: info.width * scale, height: info.height * scale }}
          >
            <PageCanvas doc={pdf.doc} page={page} scale={scale} />
            <div
              className={css.layer}
              data-tool={tool}
              style={{ fontFamily: `"${DOCUMENT_FONT}", Arial, sans-serif`, lineHeight: LINE_HEIGHT }}
              onClick={(event) => clickPage(event, page)}
            >
              {pdf.widgets.filter((widget) => widget.page === page).map(renderField)}
              {items.present.filter((item) => item.page === page && item.id !== draft?.id).map((item) => (
                <PlacedItem
                  key={item.id}
                  item={item}
                  scale={scale}
                  selected={selected === item.id}
                  onSelect={() => setSelected(item.id)}
                  onChange={(patch, live) => change(item.id, patch, live)}
                  onRemove={() => remove(item.id)}
                  onEdit={() => {
                    if (item.kind !== 'text') return;
                    setSelected(null);
                    setDraft(item);
                  }}
                />
              ))}
              {draft?.page === page && (
                <TextDraft
                  draft={draft}
                  scale={scale}
                  onChange={(patch) => {
                    setDraft({ ...draft, ...patch });
                    if (patch.size) setTextSize(patch.size);
                  }}
                  onCommit={commitDraft}
                  onRemove={() => {
                    setDraft(null);
                    if (items.present.some((item) => item.id === draft.id)) remove(draft.id);
                  }}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      {signing && (
        <SignatureDialog
          remembered={loadSignature() !== null}
          onClose={() => setSigning(null)}
          onDone={(image, remember) => {
            setSignature(image);
            saveSignature(remember ? image : null);
            placeSignature(image, signing.target);
            setSigning(null);
          }}
        />
      )}
    </div>
  );
}

/** The printed lines of every page, found in the background after opening. */
function useBlanks(pdf: OpenedPdf) {
  const blanks = useRef<Blank[][]>([]);
  useEffect(() => {
    let stale = false;
    const context = document.createElement('canvas').getContext('2d')!;
    const measure = (text: string, family: string) => {
      context.font = `100px ${family}`;
      return context.measureText(text).width;
    };
    void (async () => {
      for (let page = 0; page < pdf.pages.length && !stale; page++) {
        blanks.current[page] = await findBlanks(await pdf.doc.getPage(page + 1), measure);
      }
    })().catch((error: unknown) => {
      // Without them text goes exactly where the user clicks.
      if (!stale) console.error(error);
    });
    return () => {
      stale = true;
      blanks.current = [];
    };
  }, [pdf]);
  return blanks;
}

/** Pages fit the available width until the user zooms. */
function useZoom(viewer: React.RefObject<HTMLDivElement | null>, pdf: OpenedPdf) {
  const [fit, setFit] = useState(ACTUAL_SIZE);
  const [chosen, setChosen] = useState<number | null>(null);
  const widest = Math.max(...pdf.pages.map((page) => page.width));

  useLayoutEffect(() => {
    const element = viewer.current!;
    const measure = () => setFit(clamp((element.clientWidth - 32) / widest, 0.2, ACTUAL_SIZE * 1.25));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [viewer, widest]);

  const scale = chosen ?? fit;
  return {
    scale,
    zoomBy: (factor: number) => setChosen(clamp(scale * factor, 0.2, 6)),
    zoomFit: () => setChosen(null),
  };
}

/** The point of the document in the middle of the visible area. */
function visibleCenter(viewer: HTMLElement, pages: (HTMLElement | null)[], scale: number) {
  const view = viewer.getBoundingClientRect();
  const top = Math.max(view.top, 0);
  const bottom = Math.min(view.bottom, window.innerHeight);
  const x = view.left + view.width / 2;
  const y = (top + bottom) / 2;
  let best = { page: 0, x: 0, y: 0, distance: Infinity };
  pages.forEach((element, page) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const distance = Math.max(box.top - y, y - box.bottom, 0);
    if (distance < best.distance) best = { page, x: (x - box.left) / scale, y: (y - box.top) / scale, distance };
  });
  return best;
}

/** Whether a placed signature sits on a signature field. */
function covers(item: Item, { page, rect }: Widget): boolean {
  if (item.kind !== 'image' || item.page !== page) return false;
  const x = item.x + item.width / 2;
  const y = item.y + item.height / 2;
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function today(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(now.getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()}`;
}
