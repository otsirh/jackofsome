import { Button } from './Button.tsx';
import { useLang, useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { formatBytes } from './numbers.ts';
import type { Elements } from './Sentence.tsx';

const PATHS = {
  add: 'M12 5v14M5 12h14',
  remove: 'M6 6l12 12M18 6L6 18',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  becomes: 'M4 12h15M13 6l6 6-6 6',
} as const;

export function FileIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      viewBox="0 0 24 24" style={{ width: '1.125rem', height: '1.125rem' }} aria-hidden="true" data-icon={name}
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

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
  download: { off: boolean; onClick: () => void } | null;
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
          <Button className="btn" title={t.download} aria-label={`${t.download}: ${name}`} off={download.off} onClick={download.onClick}>
            <FileIcon name="download" /><span>{t.download}</span>
          </Button>
        )}
        <button type="button" className="file-remove" title={t.remove} aria-label={`${t.remove}: ${name}`} onClick={onRemove}><FileIcon name="remove" /></button>
      </div>
    </li>
  );
}

/** As long as a size usually gets, in thousands and in millions of bytes. In Arabic the first of these units is a whole word. */
const USUAL = [999e3, 99.9e6];

/**
 * How much all the finished files of a list took before, and how much they take now. It stands in the toolbar from the
 * beginning, empty and with room for the two sizes. So nothing moves when the first file is done.
 */
export function FilesTotal({ finished }: { finished: readonly { before: number; after: number }[] }) {
  const lang = useLang();
  const room = USUAL.map((bytes) => formatBytes(bytes, lang)).join('\n');
  const total = (which: 'before' | 'after') => formatBytes(finished.reduce((sum, file) => sum + file[which], 0), lang);
  return (
    <p className="files-total" role="status">
      <span data-room={room}>{finished.length > 0 && <><span>{total('before')}</span><FileIcon name="becomes" /></>}</span>
      <strong data-room={room}>{finished.length > 0 && total('after')}</strong>
    </p>
  );
}
