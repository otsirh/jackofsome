import type { ComponentProps } from 'react';
import { Button } from './Button.tsx';
import { FileIcon } from './FileIcon.tsx';
import type { Way } from './files.ts';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import type { Elements } from './Sentence.tsx';
import { isShareable } from './shareSheet.ts';

const isApple = () => /^(Mac|iP)/.test(navigator.platform);

/**
 * The key as people write it, and as a screen reader is told of it. What Ctrl is elsewhere, is ⌘ with Apple. The mark in front
 * of that keeps the two in their order where text is read from the right.
 */
const keyNames = () => (isApple() ? (['\u200e⌘S', 'Meta+S'] as const) : (['Ctrl+S', 'Control+S'] as const));

interface Props extends Omit<ComponentProps<typeof Button>, 'onClick' | 'children'> {
  children: Elements;
  /** What comes of it, such as `application/pdf`. A phone does not share every type. */
  fileType: string;
  /** Makes the file and hands it over: `downloadBlob()` takes the way along. */
  onClick: (way: Way) => void;
}

/**
 * The button of a tool for its finished file. Ctrl+S, or ⌘S on a Mac, presses it too: `saveWithKey()` finds it by
 * `aria-keyshortcuts`. Its title says so as well, but only where there is a mouse. It is not on the button itself: a screen
 * reader would read out the name once more after that, and the key twice.
 *
 * On a phone a second button beside it opens the share sheet. Only the way that the file takes in the end tells the two apart.
 */
export function DownloadButton({ fileType, title, off, onClick, children, ...rest }: Props) {
  const [key, spoken] = keyNames();
  const withKey = title ? `${title} (${key})` : key;
  return (
    <>
      <ShareButton fileType={fileType} off={off} onClick={onClick} />
      <Button {...rest} aria-keyshortcuts={spoken} off={off} onClick={() => onClick('download')}>
        <span className="btn-title" title={matchMedia('(any-hover: hover)').matches ? withKey : undefined}>{children}</span>
      </Button>
    </>
  );
}

/** Nothing where a file of this type cannot be shared. In a list, `name` says which file it is for. */
export function ShareButton({ fileType, name, off, onClick }: Pick<Props, 'fileType' | 'off' | 'onClick'> & { name?: string }) {
  const { share } = useMessages(messages).fileList;
  if (!isShareable(fileType)) return null;
  return (
    <Button className="btn btn-share" title={name ? `${share}: ${name}` : share} aria-label={name ? `${share}: ${name}` : share} off={off} onClick={() => onClick('share')}>
      <FileIcon name={isApple() ? 'shareOnApple' : 'shareElsewhere'} />
    </Button>
  );
}
