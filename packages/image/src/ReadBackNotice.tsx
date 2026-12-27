import { bringIntoView, useMessages } from '@jackofsome/kit';
import { useState } from 'react';
import { imageMessages } from './messages.ts';
import { readsBack } from './readback.ts';

interface Props {
  /** Does once more what ended in a `ReadBackError`. */
  onRetry: () => void;
}

/** Says why there is no result, and what to allow in the browser to get one. */
export function ReadBackNotice({ onRetry }: Props) {
  const t = useMessages(imageMessages);
  const [still, setStill] = useState(false);
  return (
    <div className="notice" ref={bringIntoView}>
      <div role="alert">
        <p>{`${t.refused} ${t.allow}`}</p>
        {still && <p>{t.still}</p>}
      </div>
      {/* Asked before anything else, while this is still the click itself: Firefox then puts the question to the person. */}
      <button type="button" className="btn" onClick={() => (readsBack() ? onRetry() : setStill(true))}>{t.again}</button>
    </div>
  );
}
