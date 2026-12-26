import {
  belongsToField, bringIntoView, Button, downloadBytes, forgetFailures, hasUnsavedWork, Hint, historyShortcut, ignoreHeldKey, keepAsking,
  LoadError, loadOnce, MissingNotice, newFileName, takeHold, Trouble, useHistory, useKeyboard, useLang, useMessages, useSaid,
  useUnsavedGuard, visiblePart, type History,
} from '@jackofsome/kit';
import { ACTUAL_SIZE, PageCanvas, pageAt, pdfMessages, PrintInstead, useZoom, visibleCenter } from '@jackofsome/pdf';
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { findBlanks, snapToBlank, type Blank } from '../engine/blanks.ts';
import { around, named } from '../engine/characters.ts';
import { writtenTexts } from '../engine/needed.ts';
import type { OpenedPdf } from '../engine/open.ts';
import { BASELINE, LINE_HEIGHT } from '../engine/text.ts';
import type { ButtonWidget, FieldValues, Item, Rect, TextItem, Widget } from '../engine/types.ts';
import { documentFontBytes, documentFontFamily, documentFonts, fitField, textWidth, useDocumentFonts } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import type { Signature } from '../signature/image.ts';
import { SignatureDialog } from '../signature/SignatureDialog.tsx';
import { loadSignature } from '../signature/store.ts';
import { FormField } from './FormField.tsx';
import { today } from './today.ts';
import { Icon, type IconName } from './Icon.tsx';
import { keepOnPage, resized, same } from './place.ts';
import { PlacedItem } from './PlacedItem.tsx';
import { TextDraft } from './TextDraft.tsx';

/**
 * Writing the file takes a library that looking at it does not, so it is fetched apart. Still, it is
 * fetched ahead of time: a new version of the site takes the old files away, and the work here with them.
 */
const loadExport = loadOnce((_: void) => import('../engine/export.ts'));

const TOOLS = ['select', 'text', 'check', 'cross', 'date'] as const satisfies IconName[];
type Tool = (typeof TOOLS)[number];

const MARK_SIZE = 14;
const SIGNATURE_WIDTH = 150;

/** Where a signature should go: into a signature field, or wherever the user is looking. */
type SignTarget = { page: number; rect: Rect } | null;

export function Editor({ pdf, onClose }: { pdf: OpenedPdf; onClose: () => void }) {
  const t = useMessages(messages);
  const { portfolio } = useMessages(pdfMessages);
  const lang = useLang();
  const hasFields = useMemo(() => pdf.widgets.some((widget) => !widget.readOnly && widget.kind !== 'signature'), [pdf]);
  const [tool, setTool] = useState<Tool>(hasFields ? 'select' : 'text');

  const items = useHistory<Item[]>([]);
  const [changes, setChanges] = useState<FieldValues>({});
  const [draft, setDraft] = useState<TextItem | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** The item in the hand, and the page it was taken from. */
  const [held, setHeld] = useState<{ id: string; page: number } | null>(null);
  const [textSize, setTextSize] = useState(12);

  const [signature, setSignature] = useState<Signature | null>(loadSignature);
  const [signing, setSigning] = useState<{ target: SignTarget } | null>(null);

  /** Where the history was when the last file was asked for, and what the form had in it. */
  const [saved, setSaved] = useState<{ items: History<Item[]>; changes: FieldValues }>({ items, changes });
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Something that the file needs did not arrive. Every time is a new message, so each has a key. */
  const [trouble, setTrouble] = useState<{ error: LoadError; key: string } | null>(null);
  /** What a text has in it that cannot be written. Apart from the others, as it is read together with that text. */
  const [unwritten, setUnwritten] = useState<string | null>(null);
  /** The places in the form that had no room for all of their text when there was to be a file. The person is asked first. */
  const [cutOff, setCutOff] = useState<Widget[]>([]);

  // With something filled in, a form is not as it was opened, also when there is nothing else on it.
  const isBlank = (present: Item[]) => present.length === 0 && Object.keys(changes).length === 0;
  const dirty = hasUnsavedWork(items, saved.items, isBlank) || changes !== saved.changes || Boolean(draft?.text.trim());
  useUnsavedGuard(dirty, t.unsaved);

  const blanks = useBlanks(pdf);

  const toolbar = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const pageElements = useRef<(HTMLDivElement | null)[]>([]);
  const { scale, zoomBy, zoomFit } = useZoom(viewer, Math.max(...pdf.pages.map((page) => page.width)));
  const keyboard = useKeyboard(
    () => viewer.current!.querySelector<HTMLElement>('[data-draft] textarea, [data-selected]')
      ?? toolbar.current!.querySelector<HTMLElement>(`[data-tool="${tool}"]`),
    items.present,
  );
  const onItem = Boolean(keyboard.on?.closest('[data-item]'));
  const { say, said } = useSaid();
  const keysId = useId();

  // ------------------------------------------------------------------ items

  /**
   * The history keeps what was asked for, by the pointer, the arrows or more text. This is what comes of it,
   * on the screen and in the file.
   */
  const place = <T extends Item>(item: T): T =>
    keepOnPage(item, pdf.pages[item.page]!, (line, text) => textWidth(line, documentFontFamily(text, lang)));
  const placed = items.present.map(place);
  /**
   * The text that is being typed, as it will be kept. Spaces at the end of a line cannot be seen. Safari places an Arabic
   * line as if they were not there, and the file would not.
   */
  const kept = draft && { ...draft, text: draft.text.replace(/[^\S\n]+$/gm, '').trimEnd() };
  /** What the file gets if it is saved now, with the text that is still being typed. */
  const written = kept ? [...items.present.filter(({ id }) => id !== kept.id), kept] : items.present;
  // Until a font has come, another one stands in for it, and a text can be narrower than it will be.
  const fontsMissing = useDocumentFonts(writtenTexts(pdf, written, changes), lang);

  const add = (item: Item) => {
    items.set((present) => [...present, item]);
    setSelected(item.id);
  };
  const remove = (id: string) => {
    items.set((present) => present.filter((item) => item.id !== id));
    setSelected(null);
    // Delete can be pressed with the item in the hand.
    setHeld(null);
    say(t.removed);
  };
  /** Returns whether there is a change to undo. An arrow pressed at the edge of the page, for one, makes none. */
  const change = (next: Item, live = false): boolean => {
    const before = placed.find((item) => item.id === next.id);
    if (!live && before && same(before, place(next))) return false;
    const apply = (present: Item[]) => present.map((item) => (item.id === next.id ? next : item));
    if (live) items.replace(apply);
    else items.set(apply);
    return true;
  };
  const resize = (item: Item, larger: boolean) => {
    const next = resized(item, larger);
    change(next);
    if (next.kind === 'text') setTextSize(next.size);
  };

  const commitDraft = () => {
    if (!kept) return;
    const original = items.present.find((item) => item.id === kept.id);
    setDraft(null);
    if (!kept.text && original) remove(kept.id);
    else if (kept.text && !original) items.set((present) => [...present, kept]);
    else if (kept.text) change(kept);
    // The keyboard goes from the text box to the text, which can be moved then.
    if (kept.text && keyboard.on) setSelected(kept.id);
  };

  const clickPage = (event: MouseEvent<HTMLDivElement>, page: number) => {
    if (event.target !== event.currentTarget) return;
    if (tool === 'select') return setSelected(null);
    const box = event.currentTarget.getBoundingClientRect();
    putAt(page, (event.clientX - box.left) / scale, (event.clientY - box.top) / scale);
  };
  /** The same for whoever has no mouse: in the middle of what is seen of the pages. */
  const putInView = () => {
    if (tool === 'select') return;
    const { page, x, y } = visibleCenter(viewer.current!, pageElements.current, scale);
    putAt(page, x, y);
    keyboard.takeFocus();
  };
  const putAt = (page: number, x: number, y: number) => {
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
    if (tool === 'date') add({ ...item, text: today(lang) });
    else {
      setSelected(null);
      setDraft(item);
    }
  };

  /** The page under the pointer, and the place on it. Under the toolbar, as out of the window, an item could not be seen. */
  const locate = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const sight = visiblePart(viewer.current!);
    const top = Math.max(sight.top, toolbar.current!.getBoundingClientRect().bottom);
    return pageAt(clientX, clientY, pageElements.current, scale, { ...sight, top });
  };
  /** What is drawn on a page: its items, and the one taken from it, for as long as that is in the hand. */
  const itemsOn = (page: number) =>
    placed.filter((item) => item.id !== draft?.id && (item.page === page || (item.id === held?.id && held.page === page)));
  const focusOn = (id: string) => {
    const element = viewer.current?.querySelector<HTMLElement>(`[data-item="${id}"], [data-field="${id}"]`) ?? null;
    element?.focus({ preventScroll: true });
    return element;
  };
  /** Where the person has something to do before there can be a file. If a font took its time, they may be at work on a page again by now. */
  const showWhere = (id: string) => {
    if (viewer.current?.contains(document.activeElement)) return;
    bringIntoView(focusOn(id));
    // Enter that is still held down on the button would add empty lines to the text there.
    ignoreHeldKey();
  };
  // An item let go on another page is another element there. The keyboard goes over to it.
  useEffect(() => {
    if (!held) return;
    return () => void focusOn(held.id);
  }, [held]);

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
      add({ id, page, kind: 'image', src: image.src, width, height, x: x - width / 2, y: y - height / 2 });
    }
    setTool('select');
    keyboard.takeFocus();
  };
  const sign = (target: SignTarget) => {
    if (!signature) return setSigning({ target });
    placeSignature(signature, target);
    // After a click the focus stays on the button. Enter held down there would lay one signature exactly on top of the other.
    ignoreHeldKey();
  };

  // ----------------------------------------------------------------- export

  useEffect(() => keepAsking(loadExport), []);

  /** Those of these places in the form that have no room for all that was typed into them. */
  const overfull = (widgets: Widget[]) => widgets.filter((widget) =>
    widget.kind === 'text' && !widget.comb && widget.field in changes && !fitField(widget, changes[widget.field] as string, lang).isWhole);
  const namesOf = (widgets: Widget[]) => [...new Set(widgets.map(({ label, page }) => `${label} (${t.page(page + 1)})`))];

  /** `known` are places where a text is cut off, and the person wants the file all the same. */
  const download = async (known: Widget[] = []) => {
    const current = { items: written, changes };
    setExporting(true);
    setProblem(null);
    setTrouble(null);
    setUnwritten(null);
    setCutOff([]);
    forgetFailures();
    try {
      const { exportPdf, LeftOutError, PictureError, UnsupportedCharactersError } = await loadExport();
      const handOver = (bytes: Uint8Array) => {
        // Writing a long one takes a while, and the person may have left it meanwhile.
        if (!viewer.current) return;
        const suffix = current.items.some((item) => item.kind === 'image') ? 'signed' : 'filled';
        downloadBytes(bytes, newFileName(pdf.fileName, `-${suffix}.pdf`), 'application/pdf');
      };
      try {
        // Only with the fonts here are the texts as wide as they will be in the file.
        await documentFonts(writtenTexts(pdf, current.items, changes), lang);
        // A large one can take minutes, and the person may have left the file by then.
        if (!viewer.current) return;
        const cut = overfull(pdf.widgets);
        const news = cut.find((widget) => !known.includes(widget));
        if (news) {
          setCutOff(cut);
          return showWhere(news.id);
        }
        handOver(await exportPdf({ ...pdf, ...current, items: current.items.map(place), loadFont: documentFontBytes, lang }));
        setSaved({ items: { ...items, present: current.items }, changes });
      } catch (error) {
        if (error instanceof LeftOutError) {
          console.error(error);
          handOver(error.bytes);
          return setProblem(t.leftOut(namesOf(error.widgets).join(', ')));
        }
        if (error instanceof PictureError) {
          console.error(error);
          // Or the same one would be placed again.
          if (signature?.src === error.item.src) setSignature(null);
          return setProblem(t.signatureFailed(error.item.page + 1));
        }
        if (!(error instanceof UnsupportedCharactersError)) throw error;
        const { characters, where: { id, page, text } } = error;
        setUnwritten(t.unsupported(page + 1, around(characters[0]!, text), named(characters, t.unknownSymbol)));
        showWhere(id);
      }
    } catch (error) {
      console.error(error);
      if (error instanceof LoadError) setTrouble({ error, key: crypto.randomUUID() });
      else setProblem(t.exportFailed);
    } finally {
      setExporting(false);
    }
  };

  // -------------------------------------------------------------- shortcuts

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // What is filled into the form is not in this history. Ctrl+Z there would leave it, and take back a mark instead.
      if (belongsToField(event) || (event.target as HTMLElement).closest(`.${css.formField}`)) return;
      const step = historyShortcut(event);
      if (step) {
        event.preventDefault();
        // The drag would go on without its step to undo.
        if (held) return;
        if (step === 'undo') items.undo();
        else items.redo();
      } else if (event.key === 'Escape') {
        setSelected(null);
        // From an item the keyboard goes back to the tool, which is there for the next one.
        if (onItem) keyboard.takeFocus();
        else setTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [held, items.redo, items.undo, onItem]);

  // ----------------------------------------------------------------- render

  const buttonsById = useMemo(
    () => new Map(pdf.widgets.flatMap((widget): [string, ButtonWidget][] =>
      widget.kind === 'checkbox' || widget.kind === 'radio' ? [[widget.id, widget]] : [])),
    [pdf],
  );
  const setField = (field: string, value: string | string[]) => setChanges((current) => ({ ...current, [field]: value }));
  const renderField = (widget: Widget) => {
    // A field that is already digitally signed shows that signature; leave it be.
    if (widget.kind === 'signature' && (pdf.digitallySigned || placed.some((item) => covers(item, widget)))) return null;
    const value = changes[widget.field] ?? pdf.values[widget.field] ?? '';
    return (
      <FormField
        key={widget.id}
        widget={widget}
        value={value}
        isChanged={widget.field in changes}
        chosen={typeof value === 'string' ? buttonsById.get(value) : undefined}
        scale={scale}
        onChange={(next) => setField(widget.field, next)}
        onSign={() => sign({ page: widget.page, rect: widget.rect })}
      />
    );
  };

  // Shorter by now, a text may have room, and then there is nothing left to ask.
  const stillCut = namesOf(overfull(cutOff));
  const hint = tool === 'select' && hasFields && items.present.length === 0 ? t.hints.fields : t.hints[tool];
  /** What the keyboard is on, for the hint. */
  const thing = draft && keyboard.on ? 'typing' : onItem && (placed.find(({ id }) => id === selected)?.kind === 'text' ? 'text' : 'other');

  return (
    <main className={css.editor}>
      <PrintInstead />
      <div className={`toolbar ${css.toolbar}`} role="toolbar" aria-label={pdf.fileName} ref={toolbar}>
        <div className={css.group}>
          {TOOLS.map((name) => (
            <button
              key={name} type="button" className="btn" data-tool={name} aria-pressed={tool === name} title={t[name]}
              onClick={(event) => (keyboard.asksToPut(event, tool === name) ? putInView() : setTool(name))}
            >
              <Icon name={name} /><span className={css.toolLabel}>{t[name]}</span>
            </button>
          ))}
          <button type="button" className="btn" data-once title={t.sign} onClick={() => sign(null)}>
            <Icon name="sign" /><span className={css.toolLabelKeep}>{t.sign}</span>
          </button>
          {signature && (
            <button type="button" className="btn" aria-label={t.changeSignature} title={t.changeSignature} onClick={() => setSigning({ target: null })}><Icon name="edit" /></button>
          )}
        </div>
        <div className={css.group}>
          <Button className="btn" aria-label={t.undo} title={t.undo} off={!items.canUndo} onClick={items.undo}><Icon name="undo" /></Button>
          <Button className="btn" aria-label={t.redo} title={t.redo} off={!items.canRedo} onClick={items.redo}><Icon name="redo" /></Button>
        </div>
        <div className={css.group}>
          <button type="button" className="btn" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomBy(1 / 1.2)}><Icon name="minus" /></button>
          <button type="button" className={css.zoom} title={t.zoomFit} onClick={zoomFit}>{Math.round((scale / ACTUAL_SIZE) * 100)}%</button>
          <button type="button" className="btn" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomBy(1.2)}><Icon name="plus" /></button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.otherFile}</button>
          <Button className="btn btn-primary" off={exporting} onClick={() => void download()}>
            <Icon name="download" />{!exporting ? t.download : fontsMissing ? t.loadingFont : t.preparing}
          </Button>
        </div>
        {unwritten && <p className="error" role="alert">{unwritten}</p>}
        {stillCut.length > 0 && (
          <p className="error" role="alert">
            {t.cutOff(stillCut.length > 5 ? `${stillCut.slice(0, 5).join(', ')}…` : stillCut.join(', '))}{' '}
            <button type="button" className={css.link} onClick={() => void download(cutOff)}>{t.downloadAnyway}</button>
          </p>
        )}
      </div>

      <div className={css.messages}>
        {problem && <p className="error" role="alert" ref={bringIntoView}>{problem}</p>}
        {trouble && (
          <div key={trouble.key} className="notice" ref={bringIntoView}>
            <Trouble error={trouble.error} intro={t.notSaved} caution={t.reloadLoses} onArrived={() => void download()} />
          </div>
        )}
        {pdf.isPortfolio && <p className="notice" role="status">{portfolio}</p>}
        {pdf.digitallySigned && <p className="notice" role="status">{t.digitallySigned}</p>}
        {pdf.password && <p className="notice" role="status">{t.unlocked}</p>}
        {pdf.hasCalculations && <p className="notice" role="status">{t.calculations}</p>}
        <Hint
          id={keysId} on={keyboard.on} tool={tool} text={hint} button={hint === t.hints.fields ? '' : t.keys[tool === 'select' ? 'select' : 'put']}
          keys={t.keys} things={['text', 'other', 'typing']} thing={thing}
        />
        {said}
      </div>

      <div className={css.viewer} ref={viewer}>
        {pdf.pages.map((info, page) => (
          <div
            key={page}
            ref={(element) => void (pageElements.current[page] = element)}
            className={`paper ${css.page}`}
            role="region"
            aria-label={t.page(page + 1)}
            style={{ width: info.width * scale, height: info.height * scale }}
          >
            {/* The form fields are real inputs on top, so the page is drawn without them. */}
            <PageCanvas doc={pdf.doc} page={page} scale={scale} fields={false} className={css.canvas} />
            <div
              className={css.layer}
              data-tool={tool}
              style={{ fontFamily: documentFontFamily('', lang), lineHeight: LINE_HEIGHT }}
              // Where text is selected, a click would be none as soon as the hand slips. A finger may be about to scroll.
              onPointerDown={(event) => event.target === event.currentTarget && event.pointerType !== 'touch' && takeHold()}
              onClick={(event) => clickPage(event, page)}
            >
              {pdf.widgets.filter((widget) => widget.page === page).map(renderField)}
              {itemsOn(page).map((item) => (
                <PlacedItem
                  key={item.id}
                  item={item}
                  describedBy={`${keysId}-${item.kind === 'text' ? 'text' : 'other'}`}
                  page={info}
                  scale={scale}
                  selected={selected === item.id}
                  away={item.page !== page}
                  locate={locate}
                  onSelect={() => setSelected(item.id)}
                  onHold={(holds) => setHeld(holds ? { id: item.id, page } : null)}
                  onChange={change}
                  onResize={(larger) => resize(item, larger)}
                  onRemove={() => remove(item.id)}
                  onEdit={() => {
                    // As it was asked for: a line that had to be smaller gets its size back if it is broken in two.
                    const asked = items.present.find(({ id }) => id === item.id);
                    if (asked?.kind !== 'text') return;
                    setSelected(null);
                    setDraft(asked);
                    keyboard.takeFocus();
                  }}
                />
              ))}
              {draft?.page === page && (
                <TextDraft
                  draft={place(draft)}
                  describedBy={`${keysId}-typing`}
                  scale={scale}
                  onType={(text) => setDraft({ ...draft, text })}
                  onResize={(larger) => {
                    const { size } = resized(place(draft), larger);
                    setDraft({ ...draft, size });
                    setTextSize(size);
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
      <MissingNotice />

      {signing && (
        <SignatureDialog
          onClose={() => setSigning(null)}
          onDone={(image) => {
            setSignature(image);
            placeSignature(image, signing.target);
            setSigning(null);
          }}
        />
      )}
    </main>
  );
}

/** The printed lines of every page, found in the background after opening. */
function useBlanks(pdf: OpenedPdf) {
  const blanks = useRef<Blank[][]>([]);
  useEffect(() => {
    let stale = false;
    void (async () => {
      for (let page = 0; page < pdf.pages.length && !stale; page++) {
        blanks.current[page] = await findBlanks(await pdf.doc.getPage(page + 1), textWidth);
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

/** Whether a placed signature sits on a signature field. */
function covers(item: Item, { page, rect }: Widget): boolean {
  if (item.kind !== 'image' || item.page !== page) return false;
  const x = item.x + item.width / 2;
  const y = item.y + item.height / 2;
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}
