import { useMessages } from '@jackofsome/kit';
import type { Leftover } from './engine/check.ts';
import { read, says } from './engine/same.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-redact.module.css';
import type { Saved } from './save.ts';

interface Props {
  result: Saved;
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
export function Outcome({ result, onCover, covering, added, onDownload, onShow }: Props) {
  const t = useMessages(messages);

  const { leftovers, searched, tooShort, unread, unreadOn, closed } = result;
  const list = (texts: string[]) => (
    <ul className={css.sought}>
      {texts.map((text) => <li key={text} className={css.words} dir="auto">{text}</li>)}
    </ul>
  );
  const buttonsTo = (pages: number[]) => pages.map((page) => (
    <button key={page} type="button" className="btn" onClick={() => onShow(page)}>{t.page(page + 1)}</button>
  ));
  // Nobody asked for these.
  const also = result.alsoPictures > 0 && <p>{t.alsoPictures(result.alsoPictures)}</p>;
  // Also when nothing was searched for: a picture that was covered may be in there as well.
  const notLookedInto = closed.length > 0 && (
    <>
      <p>{t.closed}</p>
      <ul className={css.found}>
        {closed.map(({ name, count, pages }) => (
          <li key={name ?? ''}>
            <span className={css.words} dir="auto">{name ?? t.closedData}</span>
            {count > 1 && <span>× {count}</span>}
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
      {searched.length > 0 && unreadOn.length > 0 && <p>{t.unreadOn(unreadOn.map((page) => page + 1).join(', '))}</p>}
      {tooShort.length > 0 && <><p>{t.tooShort}</p>{list(tooShort)}</>}
      {unread.length > 0 && <><p>{t.unread}</p>{list(unread)}</>}
    </>
  );

  if (leftovers.length > 0) {
    const canCover = added === 0 && leftovers.some(({ pages }) => pages.length > 0);
    // A number found together with the line it stood in is said once. So is a text that is there twice, spaced in two ways.
    const isIn = (one: Leftover, other: Leftover) => String(other.pages) === String(one.pages) && says(read(other.text), one.text);
    const said = leftovers.filter((one, index) => !leftovers.some((other, at) => at !== index && isIn(one, other) && (at < index || !isIn(other, one))));
    return (
      <section className={css.outcome} data-kind="warning" role="alert">
        <h2><Icon name="warning" />{t.stillThere}</h2>
        <p>{t.stillThereWhy}</p>
        <ul className={css.found}>
          {said.map(({ text, pages }) => (
            <li key={text}>
              <span className={css.words} dir="auto">{text}</span>
              {buttonsTo(pages)}
              {pages.length === 0 && <span>{t.outOfSight}</span>}
            </li>
          ))}
        </ul>
        <p>{added > 0 ? t.coveredThere(added) : t.stillThereNext}</p>
        {/* Not read out: the whole warning would be, again and again, with every page that is counted. */}
        <div className={css.choices} aria-live="off">
          {canCover && (
            <button type="button" className="btn btn-primary" disabled={covering !== null} onClick={onCover}><Icon name="box" />{covering ?? t.coverThere}</button>
          )}
          {onDownload && <button type="button" className="btn" onClick={onDownload}><Icon name="download" />{t.downloadAnyway}</button>}
        </div>
        {also}
        {notLookedInto}
        {byHand}
      </section>
    );
  }

  return (
    <section className={css.outcome} data-kind="done" role="status">
      <h2><Icon name="done" />{t.done}</h2>
      <p>{t.nowPictures(result.pictures)}</p>
      {also}
      {notLookedInto}
      {searched.length > 0 && <><p>{closed.length > 0 ? t.searchedRest : t.searched}</p>{list(searched)}</>}
      {byHand}
      {searched.length + tooShort.length + unread.length === 0 && <p>{t.nothingToSearch}</p>}
      {result.named && <p>{t.renamed}</p>}
      <p className={css.muted}>{t.blind} {t.dropped}</p>
    </section>
  );
}
