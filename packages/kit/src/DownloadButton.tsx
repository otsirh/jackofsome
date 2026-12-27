import type { ComponentProps } from 'react';
import { Button } from './Button.tsx';

/**
 * The key as people write it, and as a screen reader is told of it. What Ctrl is elsewhere, is ⌘ with Apple. The mark in front
 * of that keeps the two in their order where text is read from the right.
 */
const keyNames = () => (/^(Mac|iP)/.test(navigator.platform) ? (['\u200e⌘S', 'Meta+S'] as const) : (['Ctrl+S', 'Control+S'] as const));

/**
 * The button of a tool for its finished file. Ctrl+S, or ⌘S on a Mac, presses it too: `saveWithKey()` finds it by
 * `aria-keyshortcuts`. Its title says so as well, but only where there is a mouse. Nobody else sees a title, and a phone
 * would read out a key that it does not have.
 */
export function DownloadButton({ title, ...rest }: ComponentProps<typeof Button>) {
  const [key, spoken] = keyNames();
  const withKey = title ? `${title} (${key})` : key;
  return <Button {...rest} title={matchMedia('(any-hover: hover)').matches ? withKey : title} aria-keyshortcuts={spoken} />;
}
