import { useEffect, useState } from 'react';
import { Button } from './Button.tsx';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { say } from './said.tsx';

interface Props {
  /** A function when the text takes work to make: it is then made only if it is asked for. Null if there is none after all. */
  text: string | (() => string | null);
  label?: string;
  /** What the text belongs to, if one button serves one thing after another. It says "Copied" only of the one it was pressed for. */
  about?: unknown;
  /** There is nothing here that could be copied. */
  off?: boolean;
  /** Called once the text is really there, and not already when the button is pressed. */
  onCopied?: () => void;
}

export function CopyButton({ text, label, about, off = false, onCopied }: Props) {
  const t = useMessages(messages);
  const name = label ?? t.copy;
  const [result, setResult] = useState<{ says: 'copied' | 'copyFailed'; about: unknown } | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const tell = (says: 'copied' | 'copyFailed') => {
    setResult({ says, about });
    say(t[says]);
  };
  const copy = async () => {
    try {
      const copied = typeof text === 'function' ? text() : text;
      // What the button may still say of an earlier press is not true of this one.
      if (copied === null) return setResult(null);
      // Missing altogether on a page that was not served securely.
      await navigator.clipboard.writeText(copied);
      tell('copied');
      onCopied?.();
    } catch {
      tell('copyFailed');
    }
  };

  const says = result && result.about === about ? result.says : null;
  return (
    // The style keeps room for all it can say, so that nothing beside the button or under it moves for these two seconds. Its name
    // stays: of a new one some screen readers speak and others do not.
    <Button off={off} className="btn btn-steady" data-texts={[name, t.copied, t.copyFailed].join('\n')} aria-label={name} onClick={() => void copy()}>
      {says ? t[says] : name}
    </Button>
  );
}
