import { useMessages } from '@jackofsome/kit';
import { messages } from './messages.ts';

/**
 * What comes out if somebody prints a tool that changes a PDF, in place of all that follows it. The screen is not the document:
 * it has fewer pixels than paper has dots, and the pages that are far away are not drawn.
 */
export function PrintInstead() {
  const t = useMessages(messages);
  return <p className="print-only print-instead">{t.print}</p>;
}
