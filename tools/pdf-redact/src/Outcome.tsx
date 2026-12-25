import { useMessages } from '@handy/kit';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-redact.module.css';
import type { Saved } from './save.ts';

interface Props {
  result: Saved;
  /** Offered while the boxes are still the ones the file was made with. */
  onDownload: (() => void) | null;
  /** Zero-based. */
  onShow: (page: number) => void;
}

/** What the look through the finished file found. */
export function Outcome({ result, onDownload, onShow }: Props) {
  const t = useMessages(messages);

  if (result.leftovers.length > 0) {
    return (
      <section className={css.outcome} data-kind="warning" role="alert">
        <h2><Icon name="warning" />{t.stillThere}</h2>
        <p>{t.stillThereWhy}</p>
        <ul className={css.found}>
          {result.leftovers.map(({ text, pages }) => (
            <li key={text}>
              <span className={css.words} dir="auto">{text}</span>
              {pages.map((page) => (
                <button key={page} type="button" className="btn" onClick={() => onShow(page)}>{t.page(page + 1)}</button>
              ))}
              {pages.length === 0 && <span>{t.outOfSight}</span>}
            </li>
          ))}
        </ul>
        <p>{t.stillThereNext}</p>
        {onDownload && (
          <p><button type="button" className="btn" onClick={onDownload}><Icon name="download" />{t.downloadAnyway}</button></p>
        )}
      </section>
    );
  }

  return (
    <section className={css.outcome} data-kind="done" role="status">
      <h2><Icon name="done" />{t.done}</h2>
      <p>{t.nowPictures(result.pictures)}</p>
      {result.hidden.length === 0 ? <p>{t.nothingToSearch}</p> : (
        <>
          <p>{t.searched}</p>
          <ul className={css.sought}>
            {result.hidden.map((text) => <li key={text} className={css.words} dir="auto">{text}</li>)}
          </ul>
        </>
      )}
      {result.named && <p>{t.renamed}</p>}
      <p className={css.muted}>{t.blind} {t.dropped}</p>
    </section>
  );
}
