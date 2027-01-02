import { useEffect } from 'react';
import { Button } from './Button.tsx';
import { ShareButton } from './DownloadButton.tsx';
import { FileIcon } from './FileIcon.tsx';
import type { Way } from './files.ts';
import { useLang, useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { formatBytes } from './numbers.ts';
import { say } from './said.tsx';
import type { Elements } from './Sentence.tsx';

interface Props {
  /** Where it stands in the list, counted from 1. */
  number: number;
  name: string;
  /** How large the file is that it came as. Null for a folder that is not open yet. */
  size: number | null;
  preview?: Elements;
  /** What is known of the file besides its size. */
  facts?: Elements;
  /** What came of it so far. */
  children?: Elements;
  /** Hands over what was made of this one alone. Null where the button for all of them does the same. */
  download: { fileType: string; off: boolean; onClick: (way: Way) => void } | null;
  onRemove: () => void;
}

/**
 * A file in the list of a tool that works on several, with what came of it, so that nobody has to look for the one that
 * something went wrong with. The rows stand in a `<ul className="file-list">`.
 */
export function FileRow({ number, name, size, preview, facts, children, download, onRemove }: Props) {
  const { fileList: t } = useMessages(messages);
  const lang = useLang();
  return (
    <li className="file-row" data-number={number}>
      {preview}
      <div className="file-about">
        <p className="file-name" title={name} translate="no"><bdi>{name}</bdi></p>
        <p className="file-facts">
          {size !== null && <span>{formatBytes(size, lang)}</span>}
          {facts}
        </p>
        {children}
      </div>
      <div className="file-actions">
        {download && (
          <>
            <ShareButton {...download} name={name} />
            <Button className="btn" title={`${t.download}: ${name}`} aria-label={`${t.download}: ${name}`} off={download.off} onClick={() => download.onClick('download')}>
              <FileIcon name="download" /><span>{t.download}</span>
            </Button>
          </>
        )}
        <button type="button" className="file-remove" title={`${t.remove}: ${name}`} aria-label={`${t.remove}: ${name}`} onClick={onRemove}><FileIcon name="remove" /></button>
      </div>
    </li>
  );
}

/** As long as a size usually gets, in thousands and in millions of bytes. In Arabic the first of these units is a whole word. */
const USUAL = [999e3, 99.9e6];

/**
 * How much all the finished files of a list took before, and how much they take now. It stands in the toolbar from the
 * beginning, empty and with room for the two sizes. So nothing moves when the first file is done.
 *
 * It is said once, when nothing `isPending` any more. An arrow between two sizes says nothing to whoever does not see it.
 */
export function FilesTotal({ finished, isPending }: { finished: readonly { before: number; after: number }[]; isPending: boolean }) {
  const { fileList: t } = useMessages(messages);
  const lang = useLang();
  const room = USUAL.map((bytes) => formatBytes(bytes, lang)).join('\n');
  const total = (which: 'before' | 'after') => formatBytes(finished.reduce((sum, file) => sum + file[which], 0), lang);
  const words = finished.length > 0 ? t.becomes(total('before'), total('after')) : '';
  useEffect(() => {
    if (!isPending) say(words);
  }, [isPending, words]);
  return (
    <p className="files-total">
      <span className="said">{words}</span>
      <span data-room={room} aria-hidden>{finished.length > 0 && <><span>{total('before')}</span><FileIcon name="becomes" /></>}</span>
      <strong data-room={room} aria-hidden>{finished.length > 0 && total('after')}</strong>
    </p>
  );
}
