import { Trouble, useMessages } from '@jackofsome/kit';
import { messages } from './messages.ts';
import { useMissing } from './waiting.ts';

/**
 * Says that a file of the site did not arrive, for as long as something waits for one, and asks for it again. A tool that
 * opens PDFs has this on every screen where it opens or shows them.
 */
export function MissingNotice() {
  const t = useMessages(messages);
  const missing = useMissing();
  return missing && (
    <div className="notice notice-afloat">
      <Trouble key={missing.reason} error={missing} caution={t.saveFirst} onArrived={() => {}} />
    </div>
  );
}

/** What there is to see of a page: all of it, all but a picture that cannot be read, or nothing, as it cannot be drawn. See `draw`. */
export type Shown = 'whole' | 'part' | 'nothing';

/** Stands over a page that is not on the screen as it should be. `shown` is null until it is known what there is to see of it. */
export function PageNote({ shown }: { shown: Shown | null }) {
  const t = useMessages(messages);
  const missing = useMissing();
  const says = shown === 'nothing' ? t.unshown : shown === 'part' ? t.unread : shown === null && missing ? t.notYet : null;
  return says && <span className="page-note" dir="auto">{says}</span>;
}
