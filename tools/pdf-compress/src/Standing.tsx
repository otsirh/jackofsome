import { FileIcon, formatBytes, formatChange, kitMessages, useLang, useMessages } from '@jackofsome/kit';
import { useOtherReasons } from '@jackofsome/pdf';
import type { Progress } from './engine/compress.ts';
import { failureFor, type Item, type Made } from './files.ts';
import { messages } from './messages.ts';
import type { Opened } from './open.ts';
import css from './pdf-compress.module.css';

interface Props {
  /** It is open. */
  item: Item;
  /** What to get it under. */
  limit: number;
  /** It is the one that is being worked on, or is about to be. */
  isNext: boolean;
  progress: Progress | null;
}

/** What came of a file with this limit, or how far the work on it is. */
export function Standing({ item, limit, isNext, progress }: Props) {
  const t = useMessages(messages);
  const { fileList } = useMessages(kitMessages);
  const otherReasons = useOtherReasons();
  const { size } = item.opened!;
  const failure = failureFor(item, limit);
  if (failure) return <p className="error" role="alert">{failure === 'failed' ? t.failed : otherReasons[failure]}</p>;
  if (size <= limit) return <p role="status">{t.already}</p>;
  if (item.made?.limit === limit) return <Verdict made={item.made} size={size} />;
  if (!isNext) return <p className={css.muted} role="status">{fileList.waiting}</p>;
  return (
    <div className={css.working} role="status">
      <p className={css.muted}>{progress ? t.progress(progress.attempt, progress.picture, progress.pictures) : t.working}</p>
      <progress max={progress?.pictures ?? 1} value={progress ? progress.picture - 1 : undefined} />
    </div>
  );
}

/** What came of it: how small the file got, and if that is not small enough, why. */
function Verdict({ made, size }: { made: Made; size: number }) {
  const t = useMessages(messages);
  const lang = useLang();
  const { blob, limit } = made;
  const after = blob?.size ?? size;
  // Text, fonts and drawings alone may take more than the limit. Otherwise the pictures have given all they can, or all that
  // the browser managed, or some of them were not whole to begin with.
  const why = made.rest > limit ? t.rest(formatBytes(Math.min(made.rest, after), lang))
    : made.failed > 0 ? t.gaveUp
    : made.broken > 0 ? t.broken(made.broken)
    : t.floor;
  // A copy that was left out is a loss as well, and is spoken of below.
  const how = made.recoded > 0 ? t.recoded(made.recoded) : !made.leftOut && t.lossless;
  return (
    <>
      {blob && <Smaller size={size} blob={blob} />}
      {after <= limit ? (
        how && <p className={css.muted}>{how}</p>
      ) : (
        <p className="notice" role="status">{blob ? t.short(formatBytes(limit, lang)) : t.cannot} {why}</p>
      )}
    </>
  );
}

export function Smaller({ size, blob }: { size: number; blob: Blob }) {
  const lang = useLang();
  return (
    <p className={css.result} role="status">
      <FileIcon name="becomes" />
      <strong>{formatBytes(blob.size, lang)}</strong>
      <span dir="ltr" className={css.shrank}>{formatChange(blob.size / size - 1, lang)}</span>
    </p>
  );
}

/** What to know of the new file before it goes anywhere. */
export function Cautions({ made, opened }: { made: Made; opened: Opened }) {
  const t = useMessages(messages);
  return made.blob && (
    <>
      {made.leftOut && <p className="notice" role="status">{t.privateCopy}</p>}
      {opened.digitallySigned && <p className="notice" role="status">{t.digitallySigned}</p>}
      {opened.password && <p className="notice" role="status">{t.unlocked}</p>}
    </>
  );
}
