import { Button, kitMessages, later, sayPanel, Status, useMessages, usePageNumbers, useShowOnce, type Way } from '@jackofsome/kit';
import { pdfMessages } from '@jackofsome/pdf';
import { useEffect, useRef, useState } from 'react';
import type { Leftover } from './engine/check.ts';
import { read, says } from './engine/same.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-redact.module.css';
import type { Saved } from './save.ts';

interface Props {
  result: Saved;
  /** The boxes are still the ones the file was made with. */
  upToDate: boolean;
  /** The person has the file. Inside another app that can take a while, see `downloadBlob()`. */
  isTaken: boolean;
  /** How it was asked for, if not to be saved. */
  way?: Way;
  /** Puts boxes over what was found on the pages. */
  onCover: () => void;
  /** How far that has come, while it goes on. */
  covering: string | null;
  /** How many of those boxes there are. Offered again once they are all taken away. */
  added: number;
  /** Offered while the boxes are still the ones the file was made with. */
  onDownload: (() => void) | null;
  /** Zero-based. */
  onShow: (page: number) => void;
}

/** What the look through the finished file found. */
export function Outcome({ result, upToDate, isTaken, way = 'download', onCover, covering, added, onDownload, onShow }: Props) {
  const t = useMessages(messages);
  const { outdated } = useMessages(kitMessages);
  const { formStopped } = useMessages(pdfMessages);
  const numbersOf = usePageNumbers();
  const showOnce = useShowOnce();
  /** Somebody has seen it while it was true of the boxes. */
  const [wasTrue, setWasTrue] = useState(upToDate);
  if (upToDate && !wasTrue) setWasTrue(true);

  const { exposed, leftovers, searched, tooShort, unread, unreadOn, unseenOn, closed, fontTellsOn } = result;
  // If the file is on its way and nobody has it yet, the shell may have more to say, and the page has to stay with that.
  const ref = isTaken || exposed.length + leftovers.length + unseenOn.length > 0 ? showOnce('outcome') : undefined;
  const panel = useRef<HTMLElement>(null);
  const isSaid = useRef(false);
  const isClean = upToDate && exposed.length + leftovers.length + unseenOn.length === 0;
  // Only a moment later the heading knows whether the person has got the file. What changes in there after that is not worth all of it again.
  useEffect(() => {
    if (!isClean || isSaid.current) return;
    return later(100, () => {
      isSaid.current = true;
      sayPanel(panel.current);
    });
  }, [isClean]);
  const list = (texts: string[]) => (
    <ul className={css.sought}>
      {texts.map((text) => <li key={text} className={css.words} dir="auto" translate="no">{text}</li>)}
    </ul>
  );
  const buttonsTo = (pages: number[]) => pages.map((page) => (
    <button key={page} type="button" className="btn" onClick={() => onShow(page)}>{t.page(page + 1)}</button>
  ));
  const downloadAnyway = onDownload && (
    <button type="button" className="btn" onClick={onDownload}>
      {way === 'share' ? <span>{t.shareAnyway}</span> : <><Icon name="download" /><span>{t.downloadAnyway}</span></>}
    </button>
  );
  // Also when something was found: whoever covers that has still not seen this.
  const unseen = unseenOn.length > 0 && (
    <>
      <p>{t.unseenOn(...numbersOf(unseenOn))}</p>
      <ul className={css.found}><li>{buttonsTo(unseenOn)}</li></ul>
    </>
  );
  // Nobody asked for these.
  const also = (
    <>
      {result.alsoPictures > 0 && <p>{t.alsoPictures(result.alsoPictures)}</p>}
      {result.changed > 0 && <p>{t.changed(result.changed)}</p>}
      {result.stoppedOn.length > 0 && <p>{formStopped(...numbersOf(result.stoppedOn))}</p>}
    </>
  );
  const fontTells = fontTellsOn.length > 0 && (
    <>
      <p>{t.fontTells}</p>
      <ul className={css.found}><li>{buttonsTo(fontTellsOn)}</li></ul>
      <p>{t.closedNext}</p>
    </>
  );
  // Also when nothing was searched for: a picture that was covered may be in there as well.
  const notLookedInto = closed.length > 0 && (
    <>
      <p>{t.closed}</p>
      <ul className={css.found}>
        {closed.map(({ name, count, pages }) => (
          <li key={name ?? ''}>
            <span className={css.words} dir="auto" translate={name ? 'no' : undefined}>{name ?? t.closedData}</span>
            {count > 1 && <span>{`× ${count}`}</span>}
            {buttonsTo(pages)}
          </li>
        ))}
      </ul>
      <p>{closed.some(({ name }) => name) ? `${t.closedFiles} ${t.closedNext}` : t.closedNext}</p>
    </>
  );
  // Also when something was found: the rest would seem to be gone.
  const byHand = (
    <>
      {searched.length > 0 && unreadOn.length > 0 && <p>{t.unreadOn(...numbersOf(unreadOn))}</p>}
      {tooShort.length > 0 && <><p>{t.tooShort}</p>{list(tooShort)}</>}
      {unread.length > 0 && <><p>{t.unread}</p>{list(unread)}</>}
      {/* Said of every file. That it has no picture would not be enough: letters may also be drawn as lines, and nobody has read those. */}
      <p>{t.blind}</p>
    </>
  );

  // The list of places still to cover stays while they are being covered.
  if (exposed.length + leftovers.length > 0) {
    const canCover = added === 0 && [...exposed, ...leftovers].some(({ pages }) => pages.length > 0);
    // A number found together with the line it stood in is said once. So is a text that is there twice, spaced in two ways.
    const isIn = (one: Leftover, other: Leftover) => String(other.pages) === String(one.pages) && says(read(other.text), one.text);
    const said = leftovers.filter((one, index) => !leftovers.some((other, at) => at !== index && isIn(one, other) && (at < index || !isIn(other, one))));
    const placesOf = (texts: Leftover[]) => (
      <ul className={css.found}>
        {texts.map(({ text, pages }) => (
          <li key={text}>
            <span className={css.words} dir="auto" translate="no">{text}</span>
            {buttonsTo(pages)}
            {pages.length === 0 && <span>{t.outOfSight}</span>}
          </li>
        ))}
      </ul>
    );
    const [next, cover] = exposed.length > 0 ? [t.coverAllNext, t.coverAll] : [t.stillThereNext, t.coverThere];
    return (
      <section ref={ref} className={css.outcome} data-kind="warning" role="alert">
        {exposed.length > 0 && (
          <>
            <h2><Icon name="warning" /><span>{t.sticksOut}</span></h2>
            <p>{t.sticksOutWhy}</p>
            {placesOf(exposed)}
          </>
        )}
        {leftovers.length > 0 && (
          <>
            <h2><Icon name="warning" /><span>{t.stillThere}</span></h2>
            <p>{t.stillThereWhy}</p>
            {placesOf(said)}
          </>
        )}
        <p>{added > 0 ? t.coveredThere(added) : next}</p>
        {/* Not read out: the whole warning would be, again and again, with every page that is counted. */}
        <div className={css.choices} aria-live="off">
          {canCover && (
            <Button className="btn btn-primary" off={covering !== null} busy={covering} onClick={onCover}><Icon name="box" /><span>{cover}</span></Button>
          )}
          {downloadAnyway}
        </div>
        {unseen}
        {also}
        {fontTells}
        {notLookedInto}
        {byHand}
      </section>
    );
  }

  // "Checked" is only true of the boxes it was said of. Whoever has changed them before that could take it for true of the new ones.
  // Of a file that nobody has yet, the shell says it.
  if (!upToDate) return isTaken && !wasTrue && <Status ref={ref} className="notice">{outdated}</Status>;
  return (
    <section
      ref={(element) => {
        panel.current = element;
        ref?.(element);
      }}
      className={css.outcome} data-kind={unseen ? 'warning' : 'done'} role={unseen ? 'alert' : 'status'} aria-live={unseen ? undefined : 'off'}
    >
      <h2>
        <Icon name={unseen ? 'warning' : 'done'} /><span>{unseen ? t.unseen : isTaken && way === 'download' ? t.done : t.checked}</span>
      </h2>
      {unseen}
      {unseen && <div className={css.choices}>{downloadAnyway}</div>}
      <p>{t.nowPictures(result.pictures)}</p>
      {also}
      {fontTells}
      {notLookedInto}
      {searched.length > 0 && <><p>{unseen || closed.length > 0 ? t.searchedRest : t.searched}</p>{list(searched)}</>}
      {searched.length + tooShort.length + unread.length === 0 && <p>{t.nothingToSearch}</p>}
      {byHand}
      {result.named && <p>{t.renamed}</p>}
      <p className={css.muted}>{t.dropped}</p>
    </section>
  );
}
