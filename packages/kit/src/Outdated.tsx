import { useState } from 'react';
import { bringIntoView } from './bringIntoView.ts';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { Status } from './said.tsx';

/**
 * Says that a file was made without something that had been done by the time it came. What is done after that is not in it
 * either, and everybody knows it.
 *
 * Every file has one of its own, with a `key` of its own. `isUpToDate` is whether the work is still as it is in that file.
 * `className` is for a box around it, which is there only together with it.
 */
export function Outdated({ isUpToDate, className }: { isUpToDate: boolean; className?: string }) {
  const { outdated } = useMessages(messages);
  const [lacksSome, setLacksSome] = useState(!isUpToDate);
  // Undo leads back to what is in the file.
  if (lacksSome && isUpToDate) setLacksSome(false);
  if (!lacksSome) return null;
  const notice = <Status className="notice" ref={bringIntoView}>{outdated}</Status>;
  return className ? <div className={className}>{notice}</div> : notice;
}
