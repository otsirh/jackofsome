import { useEffect, useState } from 'react';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';

interface Props {
  /** A function when the text takes work to make: it is then made only if it is asked for. Null if there is none after all. */
  text: string | (() => string | null);
  label?: string;
}

export function CopyButton({ text, label }: Props) {
  const t = useMessages(messages);
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const copy = async () => {
    try {
      const copied = typeof text === 'function' ? text() : text;
      // What the button may still say of an earlier press is not true of this one.
      if (copied === null) return setResult(null);
      // Missing altogether on a page that was not served securely.
      await navigator.clipboard.writeText(copied);
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  };

  return (
    <button type="button" className="btn" aria-live="polite" onClick={() => void copy()}>
      {result ? t[result] : (label ?? t.copy)}
    </button>
  );
}
