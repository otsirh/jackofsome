import { createContext, use } from 'react';

/** Every language, by its own name. A new one needs a file in each `locales` folder; a test lists what is missing. */
export const LANGS = {
  bg: 'Български',
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  pl: 'Polski',
  pt: 'Português',
  ro: 'Română',
  tr: 'Türkçe',
  el: 'Ελληνικά',
  ru: 'Русский',
  uk: 'Українська',
  ar: 'العربية',
  hi: 'हिन्दी',
  zh: '简体中文',
  ja: '日本語',
  ko: '한국어',
} as const;

export type Lang = keyof typeof LANGS;
export type Localized<T> = Record<Lang, T>;

export const isLang = (value: string | null | undefined): value is Lang => value != null && Object.hasOwn(LANGS, value);
export const direction = (lang: Lang): 'ltr' | 'rtl' => (lang === 'ar' ? 'rtl' : 'ltr');

export const LangContext = createContext<Lang>('en');

export function useLang(): Lang {
  return use(LangContext);
}

export interface Messages<T> {
  get: (lang: Lang) => Promise<T>;
}

/**
 * The texts of one tool or package, from `import.meta.glob('./locales/*.ts')`.
 * Only the language in use is downloaded.
 */
export function defineMessages<T>(files: Record<string, () => Promise<{ default: T }>>): Messages<T> {
  const loaded = new Map<Lang, Promise<T>>();
  const load = async (lang: Lang) => (await files[`./locales/${lang}.ts`]!()).default;
  return {
    get(lang) {
      let texts = loaded.get(lang);
      if (!texts) loaded.set(lang, (texts = load(lang)));
      return texts;
    },
  };
}

/** Suspends until the texts are here. */
export function useMessages<T>(messages: Messages<T>): T {
  return use(messages.get(useLang()));
}

/** Picks the word form for a number by the rules of the language, for example 1 страница, 2 страницы, 5 страниц. */
export function plural(lang: Lang, count: number, forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }): string {
  return forms[new Intl.PluralRules(lang).select(count)] ?? forms.other;
}
