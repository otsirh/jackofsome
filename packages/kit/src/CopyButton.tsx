import { useEffect, useState } from 'react';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';

interface Props {
  /** A function when the text takes work to make: it is then made only if it is asked for. */
  text: string | (() => string);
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
      // Missing altogether on a page that was not served securely.
      await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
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
