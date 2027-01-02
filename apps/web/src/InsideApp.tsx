import {
  bringIntoView, closeNoRoom, closeNotice, CopyButton, dismissWaiting, FileIcon, isInsideApp, kitMessages, Sentence, setApart, Status, takeWaiting,
  useMessages, useSaidOfFiles,
} from '@jackofsome/kit';
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { messages } from './messages.ts';

/**
 * For whoever has followed a link in another app, such as Messenger or a mail program: that files may not be saved from
 * there, said before anybody has begun to work. And, wherever the page is open, a file that was finished too late for the share
 * sheet, with a button that hands it over at once (`share()` in the kit), and one that the browser had no room for.
 */
export function InsideApp() {
  const t = useMessages(messages);
  const { close, fileList, outdated } = useMessages(kitMessages);
  const { isClosed, times, waiting, isUpToDate, noRoom } = useSaidOfFiles();
  // Apps put something of their own behind the address, such as `?fbclid=…`.
  const path = useLocation().pathname;
  // That was about the tool that is left.
  useEffect(() => closeNoRoom, [path]);
  const closeButton = (onClick: () => void) => (
    <button type="button" className="file-remove" data-once title={close} aria-label={close} onClick={onClick}><FileIcon name="remove" /></button>
  );
  return (
    <>
      {isInsideApp() && !isClosed && (
        <div className="notice notice-closable shell-notice" key={times} ref={times > 0 ? bringIntoView : undefined}>
          {/* The address can be read as well: not every app lets a page copy it. */}
          <Status><span>{`${t.insideApp} `}</span><bdi dir="ltr" translate="no">{location.host + path}</bdi></Status>
          <div>
            <CopyButton text={location.origin + path} label={t.copyAddress} />
            {closeButton(closeNotice)}
          </div>
        </div>
      )}
      {waiting && (
        <div className="notice notice-closable shell-notice" key={waiting.key} ref={bringIntoView}>
          <p role="alert"><Sentence>{isUpToDate ? t.ready(setApart(waiting.file.name)) : outdated}</Sentence></p>
          <div>
            {isUpToDate && (
              <button type="button" className="btn btn-primary" data-once onClick={() => void takeWaiting()}>
                {isInsideApp() ? fileList.download : fileList.share}
              </button>
            )}
            {closeButton(dismissWaiting)}
          </div>
        </div>
      )}
      {noRoom && (
        <div className="notice notice-closable shell-notice" key={noRoom} ref={bringIntoView}>
          <p role="alert">{t.noRoom}</p>
          <div>{closeButton(closeNoRoom)}</div>
        </div>
      )}
    </>
  );
}
