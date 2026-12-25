import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { builtIn } from './builtIn.ts';
import { useLang } from './i18n.ts';
import { LoadError } from './loading.ts';

export interface TroubleProps {
  error: unknown;
  /** Called once what was missing is here, unless this message has left the screen by then. It has to take the message away. */
  onArrived: () => void;
  /** Said before the reason. */
  intro?: string;
  /** Said wherever the page can be reloaded. */
  caution?: string;
  reload?: () => void;
  /** Asks only when the button is pressed, and not by itself: what follows would come in the way of the person's work. */
  onlyWhenPressed?: boolean;
}

/**
 * Says what went wrong and offers what helps. The page is never reloaded without the person: nobody loses work to it,
 * and a page that cannot be loaded does not go round in circles.
 */
export function Trouble({ error, onArrived, intro, caution, reload = () => location.reload(), onlyWhenPressed = false }: TroubleProps) {
  const t = builtIn[useLang()];
  const [problem, setProblem] = useState(error);
  const [tries, setTries] = useState(0);
  const [trying, setTrying] = useState(false);
  const missing = problem instanceof LoadError ? problem : null;
  const reason = missing?.reason ?? 'crashed';

  /** What to do when it is here, as of now: more may wait for it than when it was asked for. */
  const arrive = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    arrive.current = onArrived;
    return () => {
      arrive.current = null;
    };
  });
  const ask = async () => {
    try {
      await missing?.again();
    } catch (error) {
      setProblem(error);
      return false;
    }
    const act = arrive.current;
    // The person may have pressed while the page was asking by itself, and both hear of it now.
    arrive.current = null;
    act?.();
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
    if (reason !== 'offline' || onlyWhenPressed) return;
    // The browser notices a cable or an aeroplane mode, but not the end of a tunnel.
    const check = () => askUnbidden();
    const timer = setInterval(check, 5000);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [reason, onlyWhenPressed]);

  const canAsk = reason === 'offline' || reason === 'failed';
  // A file that still does not come may be stuck in the browser, and a new page can help. Without a connection it
  // would only take away the one that is there.
  const canReload = !canAsk || (reason === 'failed' && tries > 0);
  // The words for a lost connection promise to try again.
  const said = t[reason === 'offline' && onlyWhenPressed ? 'failed' : reason];
  return (
    <>
      {/* A new element for every try, or the same answer once more would look and sound as if nothing had happened. */}
      <p key={tries} className="trouble" role="alert">{[intro, said, canReload && caution].filter(Boolean).join(' ')}</p>
      {canAsk && <button key="again" type="button" className="btn btn-primary" aria-disabled={trying} onClick={() => void press()}>{t.again}</button>}
      {canReload && <button key="reload" type="button" className={canAsk ? 'btn' : 'btn btn-primary'} onClick={reload}>{t.reload}</button>}
    </>
  );
}
