import { direction, LoadError, useLang } from '@jackofsome/kit';
import { Component, startTransition, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { builtIn } from './builtIn.ts';

interface Props {
  error: unknown;
  /** Called when what was missing is here. */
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
export function Trouble({ error, onArrived, intro, caution, reload = () => location.reload() }: Props) {
  const t = builtIn[useLang()];
  const [problem, setProblem] = useState(error);
  const [tries, setTries] = useState(0);
  const [trying, setTrying] = useState(false);
  const missing = problem instanceof LoadError ? problem : null;
  const reason = missing?.reason ?? 'crashed';

  const ask = async () => {
    try {
      await missing?.again();
    } catch (error) {
      setProblem(error);
      return false;
    }
    onArrived();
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
  // would only take away the one that is there.
  const canReload = !canAsk || (reason === 'failed' && tries > 0);
  return (
    <>
      {/* A new element for every try, or the same answer once more would look and sound as if nothing had happened. */}
      <p key={tries} role="alert">{[intro, t[reason], canReload && caution].filter(Boolean).join(' ')}</p>
      {canAsk && <button key="again" type="button" className="btn btn-primary" aria-disabled={trying} onClick={() => void press()}>{t.again}</button>}
      {canReload && <button key="reload" type="button" className={canAsk ? 'btn' : 'btn btn-primary'} onClick={reload}>{t.reload}</button>}
    </>
  );
}

/** The same in place of a page, or of a part of it. */
export function TroublePage(props: Props) {
  const lang = useLang();
  return <div className="shell-message shell-trouble" lang={lang} dir={direction(lang)}><Trouble {...props} /></div>;
}

interface SafeProps {
  children: ReactNode;
  /** Stands above the message, where it takes the place of the whole page. */
  header?: (reset: () => void) => ReactNode;
}

/** Catches whatever goes wrong inside it, says so, and goes on from there as soon as that is possible. */
export class Safe extends Component<SafeProps, { caught: { error: unknown } | null }> {
  state: { caught: { error: unknown } | null } = { caught: null };

  static getDerivedStateFromError(error: unknown) {
    return { caught: { error } };
  }

  // The message stays on the screen until there is something to show in its place.
  reset = () => startTransition(() => this.setState({ caught: null }));

  render() {
    const { caught } = this.state;
    if (!caught) return this.props.children;
    return (
      <>
        {this.props.header?.(this.reset)}
        <TroublePage error={caught.error} onArrived={this.reset} />
      </>
    );
  }
}
