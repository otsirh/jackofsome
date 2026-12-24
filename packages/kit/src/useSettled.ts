import { useEffect, useState } from 'react';

/** The value once it has stopped changing for `delay` milliseconds, so that heavy work does not follow every keystroke. */
export function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
