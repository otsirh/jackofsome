import { FileIcon, formatBytes, formatChange, kitMessages, Status, useLang, useMessages } from '@jackofsome/kit';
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
  /** It is the only one. Of several, what all of them take now is said once, when the last one is done. */
  isAlone: boolean;
}

/** What came of a file with this limit, or how far the work on it is. */
export function Standing({ item, limit, isNext, progress, isAlone }: Props) {
  const t = useMessages(messages);
  const { fileList } = useMessages(kitMessages);
  const otherReasons = useOtherReasons();
  const { size } = item.opened!;
  const failure = failureFor(item, limit);
  if (failure) return <p className="error" role="alert">{failure === 'failed' ? t.failed : otherReasons[failure]}</p>;
  if (size <= limit) return isAlone ? <Status>{t.already}</Status> : <p>{t.already}</p>;
  if (item.made?.limit === limit) return <Verdict made={item.made} name={item.file.name} size={size} isAlone={isAlone} />;
  if (!isNext) return <p className={css.muted}>{fileList.waiting}</p>;
  return (
    <div className={css.working}>
      <p className={css.muted}>{progress ? t.progress(progress.attempt, progress.picture, progress.pictures) : t.working}</p>
      <progress max={progress?.pictures ?? 1} value={progress ? progress.picture - 1 : undefined} />
    </div>
  );
}

/** What came of it: how small the file got, and if that is not small enough, why. */
function Verdict({ made, name, size, isAlone }: { made: Made; name: string; size: number; isAlone: boolean }) {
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
  const shortfall = `${blob ? t.short(formatBytes(limit, lang)) : t.cannot} ${why}`;
  const how = made.recoded > 0 ? t.recoded(made.recoded) : !made.leftOut && t.lossless;
  return (
    <>
      {blob && <Smaller size={size} blob={blob} isAlone={isAlone} />}
      {after <= limit ? (
        how && (isAlone ? <Status className={css.muted}>{how}</Status> : <p className={css.muted}>{how}</p>)
      ) : (
        <Status className="notice" words={isAlone ? undefined : `${name}: ${shortfall}`}>{shortfall}</Status>
      )}
    </>
  );
}

export function Smaller({ size, blob, isAlone }: { size: number; blob: Blob; isAlone: boolean }) {
  const { fileList: t } = useMessages(kitMessages);
  const lang = useLang();
  const how = (
    <>
      <FileIcon name="becomes" />
      <span className="said">{t.now}</span>
      <strong>{formatBytes(blob.size, lang)}</strong>
      <span dir="ltr" className={css.shrank}>{formatChange(blob.size / size - 1, lang)}</span>
    </>
  );
  const facts = `file-facts ${css.result}`;
  return isAlone ? <Status className={facts} words={t.becomes(formatBytes(size, lang), formatBytes(blob.size, lang))}>{how}</Status> : <p className={facts}>{how}</p>;
}

/** What to know of the new file before it goes anywhere. */
export function Cautions({ made, opened }: { made: Made; opened: Opened }) {
  const t = useMessages(messages);
  return made.blob && (
    <>
      {made.leftOut && <Status className="notice">{t.privateCopy}</Status>}
      {made.signed && <Status className="notice">{t.digitallySigned}</Status>}
      {opened.password && <Status className="notice">{t.unlocked}</Status>}
    </>
  );
}
