import { useEffect, useState } from 'react';
import { defineMessages, useMessages } from './i18n.ts';

const messages = defineMessages({
  bg: { copy: 'Копирай', copied: 'Копирано', failed: 'Не се копира' },
  en: { copy: 'Copy', copied: 'Copied', failed: 'Could not copy' },
});

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useMessages(messages);
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  return (
    <button
      type="button" className="btn" aria-live="polite"
      onClick={() => navigator.clipboard.writeText(text).then(() => setResult('copied'), () => setResult('failed'))}
    >
      {result ? t[result] : (label ?? t.copy)}
    </button>
  );
}
