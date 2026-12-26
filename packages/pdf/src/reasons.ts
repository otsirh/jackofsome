import { builtIn, kitMessages, useLang, useMessages, type FileFailure } from '@jackofsome/kit';
import { messages } from './messages.ts';

/** What to say for the reasons of `whyNotOpened()` for which every tool has the same advice. */
export function useOtherReasons(): Record<'other-lock' | 'missing' | 'browser' | FileFailure, string> {
  const { notOpened, fileFailures } = useMessages(kitMessages);
  return { 'other-lock': useMessages(messages).otherLock, missing: builtIn[useLang()].failed, browser: notOpened, ...fileFailures };
}
