import { useMessages } from '@handy/kit';
import { Suspense, useState } from 'react';
import { imageMessages } from './messages.ts';
import { readsBack } from './readback.ts';

interface Props {
  /** Does once more what ended in a `ReadBackError`. */
  onRetry: () => void;
}

/** Says why there is no result, and what to allow in the browser to get one. */
export function ReadBackNotice(props: Props) {
  // The texts have come with the tool's own, but React waits a moment even so. Without this the whole tool would blink.
  return <Suspense><Notice {...props} /></Suspense>;
}

/** The toolbar with "Download" follows the person down the page, and the notice stands above everything. */
const bringIntoView = (notice: HTMLElement | null) => notice?.scrollIntoView({ behavior: 'smooth', block: 'center' });

function Notice({ onRetry }: Props) {
  const t = useMessages(imageMessages);
  const [still, setStill] = useState(false);
  return (
    <div className="notice" ref={bringIntoView}>
      <div role="alert">
        <p>{t.refused} {t.allow}</p>
        {still && <p>{t.still}</p>}
      </div>
      {/* Asked before anything else, while this is still the click itself: Firefox then puts the question to the person. */}
      <button type="button" className="btn" onClick={() => (readsBack() ? onRetry() : setStill(true))}>{t.again}</button>
    </div>
  );
}
