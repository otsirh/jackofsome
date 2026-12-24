import { createContext, use } from 'react';

export type Lang = 'bg' | 'en';
export type Localized<T> = Record<Lang, T>;

export const LangContext = createContext<Lang>('bg');

export function useLang(): Lang {
  return use(LangContext);
}

/** Each tool keeps its own strings; `en` must have the same shape as `bg`. */
export function defineMessages<T>(messages: { bg: T; en: NoInfer<T> }): Localized<T> {
  return messages;
}

export function useMessages<T>(messages: Localized<T>): T {
  return messages[useLang()];
}
