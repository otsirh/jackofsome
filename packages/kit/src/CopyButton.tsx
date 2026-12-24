import { useEffect, useState } from 'react';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useMessages(messages);
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  return (
    <button
      type="button" className="btn" aria-live="polite"
      onClick={() => navigator.clipboard.writeText(text).then(() => setResult('copied'), () => setResult('copyFailed'))}
    >
      {result ? t[result] : (label ?? t.copy)}
    </button>
  );
}
