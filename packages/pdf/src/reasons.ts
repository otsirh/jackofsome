import { builtIn, kitMessages, useLang, useMessages } from '@jackofsome/kit';

/** What every tool says for the two reasons of `whyNotOpened()` that have nothing to do with the file. */
export function useOtherReasons(): Record<'missing' | 'browser', string> {
  const { notOpened } = useMessages(kitMessages);
  return { missing: builtIn[useLang()].failed, browser: notOpened };
}
