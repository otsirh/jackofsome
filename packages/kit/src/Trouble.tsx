import { useEffect, useEffectEvent, useState } from 'react';
import { useHeld } from './atWork.ts';
import { builtIn } from './builtIn.ts';
import { useLang } from './i18n.ts';
import { LoadError } from './loading.ts';
import { whenSlow } from './slow.ts';

export interface TroubleProps {
  error: unknown;
  /** Called once what was missing is here, unless this message has left the screen by then. It has to take the message away. */
  onArrived: () => void;
  /** Said before the reason. */
  intro?: string;
  /** Said wherever the page can be reloaded. */
  caution?: string;
  reload?: () => void;
}

/**
 * Says what went wrong and offers what helps. The page is never reloaded without the person: nobody loses work to it,
 * and a page that cannot be loaded does not go round in circles.
 */
export function Trouble({ error, onArrived, intro, caution, reload = () => location.reload() }: TroubleProps) {
  const t = builtIn[useLang()];
  const [problem, setProblem] = useState(error);
  const [tries, setTries] = useState(0);
  const [trying, setTrying] = useState(false);
  const missing = problem instanceof LoadError ? problem : null;
  const reason = missing?.reason ?? 'crashed';

  /**
   * What was missing has come. While a pointer is down, `<Notices>` keeps this message as it was before, and with it an
   * `onArrived` that knows only the work of that time. So it is called when nothing is held any more, and only once, also
   * if the person has pressed while the page was asking by itself.
   */
  const [isHere, setIsHere] = useState(false);
  const held = useHeld();
  const arrive = useEffectEvent(onArrived);
  useEffect(() => {
    if (!isHere || held) return;
    setIsHere(false);
    arrive();
  }, [isHere, held]);
  const ask = async () => {
    // It may hang this time, and then what was said before is not true any more.
    const stop = whenSlow(() => missing && setProblem(new LoadError('slow', missing.again)));
    try {
      await missing?.again();
    } catch (error) {
      setProblem(error);
      return false;
    } finally {
      stop();
    }
    setIsHere(true);
    return true;
  };
  const press = async () => {
    if (trying) return;
    setTrying(true);
    // What was missing takes the place of all this in a moment. Until then nothing here should move.
    if (await ask()) return;
    setTrying(false);
    setTries((tries) => tries + 1);
  };

  const askUnbidden = useEffectEvent(() => void ask());
  useEffect(() => {
    if (reason !== 'offline') return;
    // The browser notices a cable or an aeroplane mode, but not the end of a tunnel.
    const check = () => askUnbidden();
    const timer = setInterval(check, 5000);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [reason]);

  const canAsk = reason === 'offline' || reason === 'failed';
  // A file that still does not come may be stuck in the browser, and a new page can help. Without a connection it
  // would only take away the one that is there, and one that is slow would have to come all over again.
  const canReload = reason === 'updated' || reason === 'crashed' || (reason === 'failed' && tries > 0);
  return (
    <>
      {/* A new element for every try, or the same answer once more would look and sound as if nothing had happened. */}
      <p key={tries} className="trouble" role="alert">{[intro, t[reason], canReload && caution].filter(Boolean).join(' ')}</p>
      {canAsk && <button key="again" type="button" className="btn btn-primary" aria-disabled={trying} onClick={() => void press()}>{t.again}</button>}
      {canReload && <button key="reload" type="button" className={canAsk ? 'btn' : 'btn btn-primary'} onClick={reload}>{t.reload}</button>}
    </>
  );
}
