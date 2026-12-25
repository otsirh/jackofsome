import { useState } from 'react';

/**
 * For what has just happened and only the eyes can tell, such as something that is no longer on the page. `say` has a
 * screen reader say it, and `said` is the place for that, which has to be on the page from the start.
 */
export function useSaid() {
  const [last, setLast] = useState({ text: '', times: 0 });
  return {
    say: (text: string) => setLast(({ times }) => ({ text, times: times + 1 })),
    // A new element each time. The same words twice in a row would otherwise be no change, and not be heard.
    said: <div className="said" aria-live="polite"><span key={last.times}>{last.text}</span></div>,
  };
}
