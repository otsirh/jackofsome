import {
  belongsToField, bringIntoView, bringMissingIntoView, builtIn, Button, downloadBlob, DownloadButton, finishedFile, forgetFailures, formatPercent,
  hasUnsavedWork, Hint, historyShortcut, ignoreHeldKey, isAtWork, isOldChrome, isPressByHand, keepAsking, LoadError, loadOnce, MissingNotice,
  newFileName, Notices, Outdated, say, Sentence, setApart, Still, takeHold, Trouble, useHistory, useKeyboard, useLang, useMessages, usePageNumbers,
  useSlow, useUnsavedGuard, useUpToDate, visiblePart, type History, type Way,
} from '@jackofsome/kit';
import { ACTUAL_SIZE, PageCanvas, pageAt, pdfMessages, PrintInstead, useZoom, visibleCenter } from '@jackofsome/pdf';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { findBlanks, snapToBlank, type Blank } from '../engine/blanks.ts';
import { around, named } from '../engine/characters.ts';
import { writtenTexts } from '../engine/needed.ts';
import { openFinished, type OpenedPdf } from '../engine/open.ts';
import { isApart } from '../engine/read.ts';
import { BASELINE, LINE_HEIGHT } from '../engine/text.ts';
import type { ButtonWidget, FieldValue, Item, TextItem, Widget } from '../engine/types.ts';
import { documentFontBytes, documentFontFamily, documentFonts, fitField, textBlock, textWidth, useDocumentFonts } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import type { Signature } from '../signature/image.ts';
import { SignatureDialog } from '../signature/SignatureDialog.tsx';
import { loadSignature, watchSignature } from '../signature/store.ts';
import { few, formOf, lookOf, looksOf, toTell } from './answer.ts';
import { fillIn, isSame, type Entry, type Work } from './entry.ts';
import { FormField } from './FormField.tsx';
import { today } from './today.ts';
import { Icon, type IconName } from './Icon.tsx';
import { keepOnPage, moved, resized, same, sameWork, sizeOf, withRoom, withText, type InLines } from './place.ts';
import { PlacedItem } from './PlacedItem.tsx';
import { TextDraft } from './TextDraft.tsx';
import { useDragged } from './useDragged.ts';
import { useMoving } from './useMoving.ts';
import { useScripts } from './useScripts.ts';

/**
 * Writing the file takes a library that looking at it does not, so it is fetched apart. Still, it is
 * fetched ahead of time: a new version of the site takes the old files away, and the work here with them.
 */
const loadExport = loadOnce((_: void) => import('../engine/export.ts'));

const TOOLS = ['select', 'text', 'check', 'cross', 'date'] as const satisfies IconName[];
type Tool = (typeof TOOLS)[number];

/** What the browser calls its own Undo and Redo. */
const OWN_UNDO: Record<string, 'undo' | 'redo'> = { historyUndo: 'undo', historyRedo: 'redo' };
/** Before it takes something back, today's Chrome names the box where it does so, and Chrome 109 the one where the cursor is. */
const NAMES_WRONG_BOX = isOldChrome();

const MARK_SIZE = 14;
const SIGNATURE_WIDTH = 150;

/** Where a signature should go: into a signature field, or wherever the user is looking. */
type SignTarget = Pick<Widget, 'page' | 'rect' | 'turn'> | null;

export function Editor({ pdf, onClose }: { pdf: OpenedPdf; onClose: () => void }) {
  const t = useMessages(messages);
  const numbersOf = usePageNumbers();
  const pdfTexts = useMessages(pdfMessages);
  const lang = useLang();
  const [hasFields, asksForPassword] = useMemo(() => {
    const toFill = pdf.widgets.filter(({ readOnly }) => !readOnly);
    return [toFill.some(({ kind }) => kind !== 'signature' && kind !== 'password'), toFill.some(({ kind }) => kind === 'password')];
  }, [pdf]);
  const [tool, setTool] = useState<Tool>(hasFields ? 'select' : 'text');

  const history = useHistory<Work>({ items: [], changes: {} });
  const { items, changes } = history.present;
  const form = useMemo(() => formOf(pdf), [pdf]);
  /** What is being typed into the form. */
  const entry = useRef<Entry | null>(null);
  /** What a file has been asked for with, until its turn comes. See `download()`. */
  const [order, setOrder] = useState<(string | number)[] | null>(null);
  const scripts = useScripts(pdf, form, history, entry, order !== null);
  /** Whether the browser is taking something back right now. */
  const isUndoing = useRef(false);
  /** The text on the page that somebody has typed in, and whether the browser has taken back all of that. */
  const typedIn = useRef<{ id: string; isBack: boolean } | null>(null);
  const { dropped, toDrag } = useDragged(({ dataset }) => pdf.widgets.find(({ id }) => id === dataset.field)?.field);
  /** What Undo or Redo has led from, and what to. */
  const [turned, setTurned] = useState<[from: Work, to: Work] | null>(null);
  const [draft, setDraft] = useState<TextItem | null>(null);
  /** What the last press on a page was on. */
  const pressedOn = useRef<EventTarget | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** The item in the hand, as the pointer has it by now. Nothing of that counts before it is let go. */
  const [held, setHeld] = useState<Item | null>(null);
  const heldId = held?.id;
  const [textSize, setTextSize] = useState(12);

  const [signature, setSignature] = useState<Signature | null>(loadSignature);
  /** Whether it goes with what this browser remembers. One that was made for this file only does not. */
  const isShared = useRef(true);
  // Another tab has remembered a signature, or another one. Whoever had it forgotten there can go on with this file all the same.
  useEffect(() => {
    const follow = (kept: Signature | null) => kept && isShared.current && setSignature(kept);
    const stop = watchSignature(follow);
    // It can have done so while the file was opening here, after the first look and before this.
    follow(loadSignature());
    return stop;
  }, []);
  const [signing, setSigning] = useState<{ target: SignTarget } | null>(null);

  /** Where the history was when the last file was asked for. */
  const [saved, setSaved] = useState<History<Work>>(history);
  /** The file is being made. Before it can be written, everything has to be here that this takes. */
  const [exporting, setExporting] = useState<'loading' | 'writing' | null>(null);
  const isSlow = useSlow(exporting === 'loading');
  const [problem, setProblem] = useState<string | null>(null);
  /** Something that the file needs did not arrive. Every time is a new message, so each has a key. */
  const [trouble, setTrouble] = useState<{ error: LoadError; key: string } | null>(null);
  /** What a text has in it that cannot be written. Apart from the others, as it is read together with that text. */
  const [unwritten, setUnwritten] = useState<string | null>(null);
  /** The fields and the texts of which the end would be missing when there was to be a file. The person is asked first. */
  const [cutOff, setCutOff] = useState<string[]>([]);
  /** The pages (zero-based) on which not every program would show what was added. The person is asked here too, and `known` is what else they know. */
  const [unseen, setUnseen] = useState<{ pages: number[]; known: (string | number)[] } | null>(null);
  /** What is in the last file that the person has got. */
  const [made, setMade] = useState<{ work: Work; key: string } | null>(null);
  /** The pages that could not be drawn here. Other programs use pdf.js as well, and what is added to such a page is not seen in them either. */
  const undrawn = useRef(new Set<number>());

  const blanks = useBlanks(pdf);

  const toolbar = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const pageElements = useRef<(HTMLDivElement | null)[]>([]);
  const { scale, zoomBy, zoomFit } = useZoom({
    viewer, pages: pageElements, widest: Math.max(...pdf.pages.map((page) => page.width)),
    selected: () => viewer.current!.querySelector('[data-selected]'),
  });
  const keyboard = useKeyboard(
    () => viewer.current!.querySelector<HTMLElement>('[data-draft] textarea, [data-selected]')
      ?? toolbar.current!.querySelector<HTMLElement>(`[data-tool="${tool}"]`),
    items,
  );
  const onItem = Boolean(keyboard.on?.closest('[data-item]'));
  const keysId = useId();

  // ------------------------------------------------------------------- form

  /** What nobody but the form itself fills in is drawn on the page, until it has something else in there. Totals are shown here from the start. */
  const aside = useMemo(() => pdf.aside.filter(({ isHidden, isTotal, field }) => !isHidden && (isTotal || scripts.written.has(field))), [pdf, scripts.written]);
  /** What the page is drawn without for that. */
  const shownHere = useMemo(() => new Map(aside.map(({ id, kind }) => [id, kind === 'text' ? 'letters' as const : 'all' as const])), [aside]);
  const seen = aside.length > 0 ? [...pdf.widgets, ...aside] : pdf.widgets;
  /** Whether this is a total that the form does not work out here. Somebody has to fill it in then, whatever the form says. */
  const isByHand = ({ isTotal, field }: Widget) => isTotal === true && (scripts.isOff || isApart(field) || (history.present.failed?.includes(field) ?? false));
  const toFillIn = seen.filter(isByHand);
  const { refused, altered } = useMemo(() => toTell(form, history.present), [form, history.present]);
  const namesOf = (widgets: Widget[]) => [...new Set(widgets.map(({ label, page }) => `${setApart(label)} (${t.page(page + 1)})`))];
  const few = (names: string[]) => (names.length > 5 ? `${names.slice(0, 5).join(', ')}…` : names.join(', '));

  // ------------------------------------------------------------------ items

  const setItems = (apply: (items: Item[]) => Item[], live = false) =>
    history[live ? 'replace' : 'set']((work) => ({ ...work, items: apply(work.items) }));
  const inLines: InLines = (item, page) => textBlock(item, page, lang);
  /**
   * The history keeps what was asked for, by the pointer, the arrows or more text. This is what comes of it,
   * on the screen and in the file.
   */
  const place = <T extends Item>(item: T): T => keepOnPage(item, pdf.pages[item.page]!, inLines);
  const placed = items.map(place);
  const byHand = <T extends Item>(item: T): T => moved(item, pdf.pages[item.page]!, inLines);
  /**
   * The text that is being typed, as it will be kept. Spaces at the end of a line cannot be seen. Safari places an Arabic
   * line as if they were not there, and the file would not.
   */
  const toKeep = (draft: TextItem): TextItem => ({ ...draft, text: draft.text.replace(/(?<![^\S\n])[^\S\n]+$/gm, '').trimEnd() });
  const kept = draft && toKeep(draft);
  /** The history as if that text was done. The file gets it as well, however far the person has got with it. */
  const now: History<Work> = !kept ? history
    : { ...history, past: [...history.past, history.present], present: { ...history.present, items: [...items.filter(({ id }) => id !== kept.id), kept] } };
  const work = now.present;
  /** What the form has filled in by itself when it was opened is nobody's work. */
  const isBlank = (state: Work) => sameWork(state, { ...state, items: [] })
    && Object.entries(state.changes).every(([field, value]) => field in scripts.begun && isSame(value, scripts.begun[field]!));
  const dirty = hasUnsavedWork(now, saved, isBlank, sameWork);
  useUnsavedGuard(dirty, t.unsaved);
  // Until a font has come, another one stands in for it, and a text can be narrower than it will be.
  const looks = useMemo(() => looksOf(form, history.present), [form, history.present]);
  const texts = () => writtenTexts({ widgets: form.places, redrawn: pdf.redrawn }, work.items, changes, looks);
  const fontsMissing = useDocumentFonts(texts(), lang);

  const add = (item: Item) => {
    setItems((items) => [...items, item]);
    setSelected(item.id);
  };
  const remove = (id: string) => {
    setItems((items) => items.filter((item) => item.id !== id));
    setSelected(null);
    // Delete can be pressed with the item in the hand.
    setHeld(null);
    say(t.removed);
  };
  /** Returns whether there is a change to undo. An arrow pressed at the edge of the page, for one, makes none. */
  const change = (next: Item, live = false): boolean => {
    const before = placed.find((item) => item.id === next.id);
    if (!live && before && same(before, place(next))) return false;
    setItems((items) => items.map((item) => (item.id === next.id ? next : item)), live);
    return true;
  };
  const resize = ({ id, page }: Item, larger: boolean) => {
    const next = resized(items.find((item) => item.id === id)!, larger, pdf.pages[page]!, inLines);
    change(next);
    if (next.kind === 'text') setTextSize(next.size);
  };

  const commitDraft = () => {
    if (!kept) return;
    const original = items.find((item) => item.id === kept.id);
    setDraft(null);
    if (!kept.text && original) remove(kept.id);
    else if (kept.text && !original) setItems((items) => [...items, kept]);
    else if (kept.text) change(kept);
    // The keyboard goes from the text box to the text, which can be moved then.
    if (kept.text && keyboard.on) setSelected(kept.id);
  };
  /** Opens a text to type in. Not every way here takes the focus from the one that is open, so that one is kept first. */
  const openDraft = (item: TextItem) => {
    commitDraft();
    setSelected(null);
    setDraft(item);
  };
  /** The bin on the text that is being typed. That one is kept first as well, and is what Undo brings back. */
  const removeDraft = () => {
    commitDraft();
    if (kept?.text) remove(kept.id);
  };

  /** A part of the text that is being typed is on its way into a field. For Undo there has to be the text as it was. */
  const moveOut = (rest: TextItem) => {
    const from = sameWork(work, history.present) ? history.present : work;
    if (from === work) history.set(() => work);
    const kept = toKeep(rest);
    const now = { ...work, items: [...items.filter(({ id }) => id !== kept.id), ...(kept.text ? [kept] : [])] };
    history.set(() => now);
    entry.current = { from, now, full: from, shortest: 0, drop: dropped.current };
  };

  /**
   * Whether a click in the small bar of an item comes from a press on the item itself. Near a finger, the engine of Safari
   * looks for something to click inside of what was touched. By a small mark it finds the bar, even if this tap has only
   * just brought it up. Whoever just misses a button has touched the page, and then that is a help.
   */
  const isMeantForItem = (event: MouseEvent): boolean => {
    const bar = (event.target as Element).closest(`.${css.itemTools}`);
    const pressed = pressedOn.current as Element | null;
    return isPressByHand(event) && bar !== null && bar.parentElement!.contains(pressed) && !bar.contains(pressed);
  };
  const clickPage = (event: MouseEvent<HTMLDivElement>, page: number) => {
    if (event.target !== event.currentTarget) return;
    // Whoever chooses a part of a text with the mouse often lets go beside its box. Browsers send the click to what holds
    // both places, and that is the page. A screen reader clicks without a press.
    if (isPressByHand(event) && pressedOn.current !== event.target) return;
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
    const { x: left, right } = line ?? { x, right: x };
    const start = { x: left, right, ...(line?.isFromRight && { isOnLineFromRight: true }) };
    const item = withRoom({ id, page, kind: 'text', ...start, y: baseline - BASELINE * size, size, text: '' }, pdf.pages[page]!, inLines);
    if (tool === 'date') add({ ...item, text: today(lang) });
    else openDraft(item);
  };

  /** Where a person sees the pages. Under the toolbar, as out of the window, nothing on them could be seen. */
  const findSight = () => {
    const sight = visiblePart(viewer.current!);
    return { ...sight, top: Math.max(sight.top, toolbar.current!.getBoundingClientRect().bottom) };
  };
  /** The page under the pointer, and the place on it. */
  const locate = ({ clientX, clientY }: { clientX: number; clientY: number }) =>
    pageAt(clientX, clientY, pageElements.current, scale, findSight());
  /** What is drawn on a page: its items, and the one that is held over it. */
  const itemsOn = (page: number) =>
    placed.filter((item) => item.id !== draft?.id && (item.page === page || (item.id === held?.id && held.page === page)));
  const focusOn = (id: string) => {
    const element = viewer.current?.querySelector<HTMLElement>(`[data-item="${id}"], [data-field="${id}"], [data-draft="${id}"] textarea`) ?? null;
    element?.focus({ preventScroll: true });
    return element;
  };
  /** Where the person has something to do before there can be a file. If a font took its time, they may be at work again by now. */
  const showWhere = (id: string) => {
    if (isAtWork()) return;
    bringIntoView(focusOn(id));
    // Enter that is still held down on the button would add empty lines to the text there.
    ignoreHeldKey();
  };
  const { by: movedBy, lift, onPointerDownCapture } = useMoving({
    chosen: items.find(({ id }) => id === selected), place, locate, sizeOn: (item, page) => sizeOf(item, pdf.pages[page]!, inLines),
    onHold: (item) => setHeld(item && byHand(item)), onPut: (item) => change(byHand(item)), onFocus: focusOn,
  });
  // An item let go on another page is another element there. The keyboard goes over to it, but not to what a palm has only touched.
  useEffect(() => {
    if (!heldId || movedBy) return;
    return () => viewer.current?.querySelector<HTMLElement>(`[data-item="${heldId}"][data-selected]`)?.focus({ preventScroll: true });
  }, [heldId]);

  // -------------------------------------------------------------- signature

  const placeSignature = (image: Signature, target: SignTarget) => {
    const ratio = image.height / image.width;
    const id = crypto.randomUUID();
    if (target) {
      const { rect, page, turn } = target;
      // On its side it is as high as it was wide.
      const slope = turn % 180 === 0 ? ratio : 1 / ratio;
      const width = Math.min(rect.width, rect.height / slope);
      const height = width * slope;
      add({
        id, page, kind: 'image', src: image.src, width, height, ...(turn && { turn }),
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
    widget.kind === 'text' && !widget.comb && widget.field in changes && !fitField(widget, looks[widget.field] ?? changes[widget.field] as string, lang).isWhole);
  /** The texts that are too long for their page even in the smallest letters. */
  const tooLong = () => work.items.filter((item) => item.kind === 'text' && !inLines(item, pdf.pages[item.page]!).isWhole);

  const isUpToDate = useUpToDate(work, sameWork);
  /** How the file was asked for last. Whoever answers a question about it, or has it tried again, still means that. */
  const [asked, setAsked] = useState<Way>('download');
  /** `known` are the fields, the texts and the pages of which the person knows it, and wants the file all the same. */
  const download = (way: Way, known: (string | number)[] = []) => {
    setAsked(way);
    setExporting('loading');
    setProblem(null);
    setTrouble(null);
    setUnwritten(null);
    setCutOff([]);
    setUnseen(null);
    setMade(null);
    forgetFailures();
    if (pdf.hasScripts) setOrder(known);
    else void write(way, known);
  };
  useEffect(() => {
    // The totals of all that is filled in have to be there first.
    if (!order || !scripts.isSettled) return;
    setOrder(null);
    void write(asked, order);
  });
  const write = async (way: Way, known: (string | number)[]) => {
    try {
      const { exportPdf, LeftOutError, PictureError, UnsupportedCharactersError } = await loadExport();
      try {
        // Only with the fonts here are the texts as wide as they will be in the file.
        await documentFonts(texts(), lang);
        setExporting('writing');
        // A large one can take minutes, and the person may have left the file by then.
        if (!viewer.current) return;
        const cut = [...overfull(seen), ...tooLong()].map(({ id }) => id);
        const news = cut.find((id) => !known.includes(id));
        if (news) {
          setCutOff(cut);
          return showWhere(news);
        }
        // A text goes into the file in the lines that it has on the screen.
        const inFile = work.items.map(place).map((item) =>
          (item.kind === 'text' ? { ...item, text: inLines(item, pdf.pages[item.page]!).lines.join('\n') } : item));
        const places = [...pdf.widgets, ...pdf.aside.filter(({ field }) => field in changes)];
        const { bytes, widgets, unseenOn } = await exportPdf({ ...pdf, ...work, widgets: places, looks, items: inFile, loadFont: documentFontBytes, lang, open: openFinished })
          .then((bytes) => ({ bytes, widgets: [], unseenOn: [] }), (error: unknown) => {
            if (!(error instanceof LeftOutError)) throw error;
            console.error(error);
            return error;
          });
        const lost = inFile.map(({ page }) => page).filter((page) => undrawn.current.has(page));
        const pages = [...new Set([...unseenOn, ...lost])].sort((one, other) => one - other);
        if (pages.some((page) => !known.includes(page))) return setUnseen({ pages, known });
        const file = await finishedFile([bytes], 'application/pdf');
        // Writing a long one takes a while, and the person may have left it meanwhile.
        if (!file || !viewer.current) return;
        const suffix = work.items.some((item) => item.kind === 'image') ? 'signed' : 'filled';
        void downloadBlob(file, newFileName(pdf.fileName, `-${suffix}.pdf`), bytes, isUpToDate, way).then((isTaken) => {
          if (!isTaken) return;
          setMade({ work, key: crypto.randomUUID() });
          if (widgets.length === 0) setSaved(now);
        });
        if (widgets.length > 0) setProblem(t.leftOut(namesOf(widgets).join(', ')));
      } catch (error) {
        if (error instanceof PictureError) {
          console.error(error);
          // Or the same one would be placed again.
          if (signature?.src === error.item.src) {
            setSignature(null);
            isShared.current = true;
          }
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
      setExporting(null);
    }
  };

  // ------------------------------------------------------------------- undo

  /** Undo or Redo. What it changes may be out of sight by now, and is shown then. */
  const turn = (way: 'undo' | 'redo') => {
    const next = way === 'undo' ? history.past.at(-1) : history.future[0];
    if (!next) return;
    entry.current = null;
    history[way]();
    setTurned([history.present, next]);
  };
  /** The fields that are not the same in both. What was filled in says more than the totals that came of it. */
  const differing = (from: Work, to: Work): Widget[] => {
    const fields = seen.filter(({ field }) => from.changes[field] !== to.changes[field]);
    const entered = fields.filter(({ isTotal }) => !isTotal);
    return entered.length > 0 ? entered : fields;
  };
  // After `useKeyboard()`, which would stay with what has the focus.
  useEffect(() => {
    if (!turned) return;
    const [from, to] = turned;
    const item = to.items.find((item) => !from.items.includes(item)) ?? from.items.find((item) => !to.items.includes(item));
    const onPage = item && place(item);
    const changed = onPage
      ? [{ ...onPage, ...sizeOf(onPage, pdf.pages[onPage.page]!, inLines) }]
      : differing(from, to).map(({ page, rect }) => ({ page, ...rect }));
    const sight = findSight();
    const isSeen = changed.some(({ page, x, y, width, height }) => {
      const sheet = pageElements.current[page]!.getBoundingClientRect();
      const [across, down] = [sheet.left + (x + width / 2) * scale, sheet.top + (y + height / 2) * scale];
      return across > sight.left && across < sight.right && down > sight.top && down < sight.bottom;
    });
    const [first] = changed;
    if (!first || isSeen) return;
    // What was taken away is no longer there to be scrolled to.
    const { page, x, y, width, height } = first;
    const spot = document.createElement('div');
    spot.style.cssText = `position: absolute; left: ${x * scale}px; top: ${y * scale}px; width: ${width * scale}px; height: ${height * scale}px;
      scroll-margin-top: ${toolbar.current!.offsetHeight}px`;
    pageElements.current[page]!.append(spot);
    spot.scrollIntoView({ block: 'center', inline: 'center' });
    spot.remove();
  }, [turned]);

  // -------------------------------------------------------------- shortcuts

  /** Whether this is a field of the form in which nobody is typing. Then it has nothing of its own to take back. */
  const isAtRest = (target: EventTarget | null) => {
    const { field } = (target as HTMLElement).dataset;
    return field !== undefined && !(entry.current?.widget?.id === field && entry.current.now === history.present);
  };
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const step = historyShortcut(event);
    if (belongsToField(event) && !(step && isAtRest(event.target))) return;
    if (step) {
      event.preventDefault();
      // What is in the hand could be gone by then.
      if (held) return;
      turn(step);
    } else if (event.key === 'Escape') {
      setSelected(null);
      // From an item the keyboard goes back to the tool, which is there for the next one.
      if (onItem) keyboard.takeFocus();
      else setTool('select');
    }
  });
  /**
   * The browser has its own undo in a menu too, and goes on with it into the fields where somebody has typed before. But it
   * does not know what has been put there since, and would mix up the two. So that is for the page as well.
   */
  const onBeforeInput = useEffectEvent((event: InputEvent) => {
    const way = OWN_UNDO[event.inputType];
    if (!way) return;
    const isNext = isUndoing.current;
    isUndoing.current = true;
    setTimeout(() => (isUndoing.current = false));
    // With nothing of its own left in the open text, the browser goes on to the form.
    const isOver = draft !== null && (typedIn.current?.id !== draft.id || (typedIn.current.isBack && way === 'undo'));
    if (!isAtRest(event.target) && !(isOver && NAMES_WRONG_BOX)) return;
    event.preventDefault();
    // One press takes back one thing, and not what lies behind a text or a signature that is only being made.
    if (!isNext && !draft && !signing) turn(way);
  });
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeinput', onBeforeInput);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeinput', onBeforeInput);
    };
  }, []);

  // ----------------------------------------------------------------- render

  const buttonsById = useMemo(
    () => new Map(form.places.flatMap((widget): [string, ButtonWidget][] =>
      widget.kind === 'checkbox' || widget.kind === 'radio' ? [[widget.id, widget]] : [])),
    [form],
  );
  const valueIn = ({ changes }: Work, { field }: Widget): FieldValue => changes[field] ?? pdf.values[field] ?? '';
  const renderField = (widget: Widget) => {
    if (widget.kind === 'signature' && placed.some((item) => covers(item, widget))) return null;
    const value = valueIn(history.present, widget);
    return (
      <FormField
        key={widget.id}
        widget={widget}
        value={value}
        look={lookOf(form, history.present, widget)}
        readOnly={widget.readOnly && !isByHand(widget)}
        isRefused={refused.some(({ field }) => field === widget.field)}
        isChanged={widget.field in changes}
        chosen={typeof value === 'string' ? buttonsById.get(value) : undefined}
        across={pdf.pages[widget.page]!.width}
        scale={scale}
        onChange={(value, typing, isCleaned) => {
          const more = fillIn(history, entry.current, { widget, value, typing, drop: dropped.current, hasScripts: pdf.hasScripts }, (work) => valueIn(work, widget));
          // Where the browser has nothing it could take back, Ctrl+Z is for the page.
          entry.current = isCleaned ? null : more;
        }}
        onSign={() => sign(widget)}
      />
    );
  };

  // Shorter by now, a text may have room, and then there is nothing left to ask.
  const stillCut = namesOf(overfull(seen.filter(({ id }) => cutOff.includes(id))));
  const [beyondPage] = tooLong();
  const anyway = asked === 'share' ? t.shareAnyway : t.downloadAnyway;
  const hint = tool === 'select' && hasFields && items.length === 0 ? t.hints.fields : t.hints[tool];
  const zoom = formatPercent(scale / ACTUAL_SIZE, lang);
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
          <Button className="btn" aria-label={t.undo} title={t.undo} off={!history.canUndo && !movedBy} onClick={() => movedBy || turn('undo')}><Icon name="undo" /></Button>
          <Button className="btn" aria-label={t.redo} title={t.redo} off={!history.canRedo} onClick={() => turn('redo')}><Icon name="redo" /></Button>
        </div>
        <div className={css.group} data-zoom>
          <button type="button" className="btn" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomBy(1 / 1.2)}><Icon name="minus" /></button>
          <button type="button" className={css.zoom} title={`${t.zoomFit}: ${zoom}`} aria-label={`${t.zoomFit}: ${zoom}`} onClick={zoomFit}>{zoom}</button>
          <button type="button" className="btn" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomBy(1.2)}><Icon name="plus" /></button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.otherFile}</button>
          <DownloadButton
            fileType="application/pdf" className="btn btn-primary" off={exporting !== null} busy={!exporting ? null : fontsMissing ? t.loadingFont : t.preparing}
            onClick={(way) => download(way)}
          >
            <Icon name="download" /><span>{t.download}</span>
          </DownloadButton>
        </div>
        <Still>
          {unwritten && <p className="error" role="alert"><Sentence>{unwritten}</Sentence></p>}
          {refused.length > 0 && <p className="error" role="alert"><Sentence>{t.refused(few(namesOf(refused)))}</Sentence></p>}
          {altered.length > 0 && <p className="notice" role="alert"><Sentence>{t.altered(few(namesOf(altered)))}</Sentence></p>}
          {(stillCut.length > 0 || beyondPage) && (
            <p className="error" role="alert">
              {stillCut.length > 0 && <Sentence>{`${t.cutOff(few(stillCut))} `}</Sentence>}
              {beyondPage && <span>{`${t.tooLong(beyondPage.page + 1)} `}</span>}
              {cutOff.length > 0 && <button type="button" className={css.link} onClick={() => download(asked, cutOff)}>{anyway}</button>}
            </p>
          )}
        </Still>
      </div>

      <Notices className={css.messages}>
        {problem && <p className="error" role="alert" ref={bringIntoView}><Sentence>{problem}</Sentence></p>}
        {unseen && (
          <p className="error" role="alert" ref={bringIntoView}>
            <span>{`${t.unseen(...numbersOf(unseen.pages))} `}</span>
            <button type="button" className={css.link} onClick={() => download(asked, [...unseen.known, ...unseen.pages])}>{anyway}</button>
          </p>
        )}
        {made && <Outdated key={made.key} isUpToDate={sameWork(work, made.work)} />}
        {isSlow && <div className="notice" ref={bringMissingIntoView}><p className="trouble" role="alert">{builtIn[lang].slow}</p></div>}
        {trouble && (
          <div key={trouble.key} className="notice" ref={bringMissingIntoView}>
            <Trouble error={trouble.error} intro={t.notSaved} caution={t.reloadLoses} onArrived={() => download(asked)} />
          </div>
        )}
        {pdf.lacksPages && <p className="notice" role="status">{pdfTexts.pagesMissing}</p>}
        {pdf.cover && <p className="notice" role="status">{pdfTexts[pdf.cover]}</p>}
        {pdf.digitallySigned && <p className="notice" role="status">{t.digitallySigned}</p>}
        {pdf.password && <p className="notice" role="status">{t.unlocked}</p>}
        {toFillIn.length > 0 && <p className="notice" role="status"><Sentence>{scripts.isOff ? t.calculations : t.notCalculated(few(namesOf(toFillIn)))}</Sentence></p>}
        {asksForPassword && <p className="notice" role="status">{t.asksForPassword}</p>}
        <Hint
          id={keysId} on={keyboard.on} tool={tool} text={hint} button={hint === t.hints.fields ? '' : t.keys[tool === 'select' ? 'select' : 'put']}
          keys={t.keys} things={['text', 'other', 'typing']} thing={thing} next={movedBy && t.moveTo[movedBy === 'mouse' ? 'click' : 'tap']}
        />
      </Notices>

      <div
        className={css.viewer} ref={viewer}
        // Whoever leaves a field is done with it. When another window comes to the front, they are still there.
        onBlur={(event) => {
          if (event.target === document.activeElement || dropped.current) return;
          entry.current = null;
          scripts.check();
        }}
        onPointerDownCapture={onPointerDownCapture}
        {...toDrag}
      >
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
            <PageCanvas
              doc={pdf.doc} page={page} scale={scale} fields={false} without={shownHere} className={css.canvas}
              onShown={(shown) => void undrawn.current[shown === 'nothing' ? 'add' : 'delete'](page)}
            />
            <div
              className={css.layer}
              data-tool={tool}
              style={{ fontFamily: documentFontFamily('', lang), lineHeight: LINE_HEIGHT }}
              onPointerDownCapture={(event) => void (pressedOn.current = event.target)}
              onClickCapture={(event) => isMeantForItem(event) && event.stopPropagation()}
              // Where text is selected, a click would be none as soon as the hand slips. A finger may be about to scroll.
              onPointerDown={(event) => event.target === event.currentTarget && event.pointerType !== 'touch' && takeHold()}
              onClick={(event) => clickPage(event, page)}
            >
              {seen.filter((widget) => widget.page === page).map(renderField)}
              {itemsOn(page).map((item) => (
                <PlacedItem
                  key={item.id}
                  item={item}
                  held={item.id === heldId ? place(held!) : null}
                  describedBy={`${keysId}-${item.kind === 'text' ? 'text' : 'other'}`}
                  page={info}
                  scale={scale}
                  selected={selected === item.id}
                  away={item.id === heldId && held!.page !== page}
                  locate={locate}
                  onSelect={() => setSelected(item.id)}
                  onHold={(item) => setHeld(item && byHand(item))}
                  onChange={(item, live) => change(byHand(item), live)}
                  onResize={(larger) => resize(item, larger)}
                  onMove={lift}
                  onRemove={() => remove(item.id)}
                  onEdit={() => {
                    // As it was asked for: a text that had to be smaller gets its size back when it is shorter.
                    const asked = items.find(({ id }) => id === item.id);
                    if (asked?.kind !== 'text') return;
                    openDraft(withRoom(asked, info, inLines));
                    keyboard.takeFocus();
                  }}
                />
              ))}
              {draft?.page === page && (
                <TextDraft
                  draft={place(draft)}
                  describedBy={`${keysId}-typing`}
                  page={info}
                  scale={scale}
                  onType={(text, typing) => {
                    const next = withText(draft, text, info);
                    setDraft(next);
                    const before = items.find(({ id }) => id === draft.id);
                    typedIn.current = { id: draft.id, isBack: typing === 'historyUndo' && text === (before?.kind === 'text' ? before.text : '') };
                    if (typing === 'deleteByDrag' && dropped.current?.box.dataset.field) moveOut(next);
                  }}
                  onResize={(larger) => {
                    const next = resized(draft, larger, info, inLines);
                    setDraft(next);
                    setTextSize(next.size);
                  }}
                  onCommit={commitDraft}
                  onRemove={removeDraft}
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
          onDone={(image, isKept) => {
            setSignature(image);
            isShared.current = isKept;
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
