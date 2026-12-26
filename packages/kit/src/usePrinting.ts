import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/**
 * Whether the page is on its way to the printer. A long list, of which the screen shows a part until somebody asks for more, is
 * all there as long as this is true: what the page does not have is not printed either.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    // The browser takes the page as it is the moment this event is over. React would change it a little later.
    const begin = () => flushSync(() => setPrinting(true));
    const end = () => setPrinting(false);
    window.addEventListener('beforeprint', begin);
    window.addEventListener('afterprint', end);
    // Should a browser not say that it is over: nobody can touch the page before that.
    window.addEventListener('pointerdown', end, true);
    return () => {
      window.removeEventListener('beforeprint', begin);
      window.removeEventListener('afterprint', end);
      window.removeEventListener('pointerdown', end, true);
    };
  }, []);
  return printing;
}
