import { builtIn, kitMessages, useLang, useMessages, type FileFailure } from '@jackofsome/kit';

/** What every tool says for the reasons of `whyNotOpened()` that have nothing to do with what is in the file. */
export function useOtherReasons(): Record<'missing' | 'browser' | FileFailure, string> {
  const { notOpened, fileFailures } = useMessages(kitMessages);
  return { missing: builtIn[useLang()].failed, browser: notOpened, ...fileFailures };
}
