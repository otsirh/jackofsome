import { downloadBlob, FileRow, isFolder, kitMessages, Status, useMessages } from '@jackofsome/kit';
import { pdfMessages, useOtherReasons } from '@jackofsome/pdf';
import type { Progress } from './engine/compress.ts';
import { failureFor, isDue, isLocked, smallerName, type Item } from './files.ts';
import { messages } from './messages.ts';
import css from './pdf-compress.module.css';
import { Cautions, Smaller, Standing } from './Standing.tsx';

interface Props {
  number: number;
  item: Item;
  /** Null as long as there is none to go by. */
  limit: number | null;
  /** It is the one that is being worked on, or is about to be. */
  isNext: boolean;
  progress: Progress | null;
  /** The only one that is left. The button for all of them does the same then as its own. */
  isAlone: boolean;
  /** Another limit is being typed, so what is ready is not handed over. */
  typing: boolean;
  onPassword: () => void;
  onRemove: () => void;
}

/** A file among several, with all that there is to say about it: the others go on, whatever is wrong with this one. */
export function Row({ number, item, limit, isNext, progress, isAlone, typing, onPassword, onRemove }: Props) {
  const t = useMessages(messages);
  const pdfTexts = useMessages(pdfMessages);
  const { fileList, late } = useMessages(kitMessages);
  const reasons = { ...t.failures, ...useOtherReasons() };
  const { file, opened, failure, made } = item;
  // Nobody has to wait for it to have what is made already.
  const isAwaited = item.isLate && isDue(item, limit);
  // Where nothing came of this limit, what was made for the one before can still be had.
  const isEarlier = failureFor(item, limit) !== null;
  const result = made?.blob && (isEarlier || made.limit === limit) ? made : null;
  return (
    <FileRow
      number={number} name={file.name} size={opened?.size ?? (isFolder(file) ? null : file.size)}
      facts={opened && <span>{t.pages(opened.pages)}</span>}
      download={isAlone && !(isEarlier && result) ? null : {
        fileType: 'application/pdf', off: typing || !result, onClick: (way) => void downloadBlob(result!.blob!, smallerName(file), undefined, undefined, way),
      }}
      onRemove={onRemove}
    >
      {(isAwaited || (!opened && !failure)) && <p className={css.muted}>{isAwaited ? late(1) : isNext ? t.opening : fileList.waiting}</p>}
      {isLocked(failure) ? (
        <div className="notice">
          <Status words={`${file.name}: ${pdfTexts.title}`}>{pdfTexts.title}</Status>
          <button type="button" className="btn" data-enter-password aria-label={`${t.enterPassword}: ${file.name}`} onClick={onPassword}>{t.enterPassword}</button>
        </div>
      ) : (
        failure && <p className="error" role="alert">{reasons[failure]}</p>
      )}
      {opened?.lacksPages && <Status className="notice">{pdfTexts.pagesMissing}</Status>}
      {opened?.cover && <Status className="notice">{pdfTexts[opened.cover]}</Status>}
      {opened && limit !== null && !isAwaited && <Standing item={item} limit={limit} isNext={isNext} progress={progress} isAlone={false} />}
      {isEarlier && result && (
        <>
          <Smaller size={opened!.size} blob={result.blob!} isAlone={false} />
          <p className={css.muted}>{fileList.before}</p>
        </>
      )}
      {result && <Cautions made={result} opened={opened!} />}
    </FileRow>
  );
}
