import { bringMissingIntoView } from './bringIntoView.ts';
import { floatInSight } from './floatInSight.ts';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { Trouble } from './Trouble.tsx';
import { useMissing } from './waiting.ts';

/**
 * Says that a file of the site did not arrive, or is long in coming, for as long as something waits for one, and asks for it
 * again. A tool that opens PDFs or images has this on every screen where it opens or shows them. In a dialog it stands
 * `inPlace`: what floats over the page is out of reach there, and makes room for it.
 */
export function MissingNotice({ inPlace = false }: { inPlace?: boolean }) {
  const t = useMessages(messages);
  const missing = useMissing();
  return missing && (
    <div className={inPlace ? 'notice' : 'notice notice-afloat'} ref={inPlace ? bringMissingIntoView : floatInSight}>
      <Trouble key={missing.reason} error={missing} caution={t.saveFirst} onArrived={() => {}} />
    </div>
  );
}
