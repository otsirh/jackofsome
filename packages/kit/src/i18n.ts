import { createContext, use } from 'react';
import { attempt, forgetFailures, loadOnce } from './loading.ts';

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
 *
 * `along` are the texts of every package that the tool shows something of, such as a dialog. They come together with
 * these: fetched only once the dialog opens, they might not come, and take the tool down with the work in it.
 */
export function defineMessages<T>(files: Record<string, () => Promise<{ default: T }>>, ...along: Messages<unknown>[]): Messages<T> {
  const load = loadOnce(async (lang: Lang) => {
    const [texts] = await Promise.all([files[`./locales/${lang}.ts`]!(), ...along.map((messages) => messages.get(lang))]);
    return texts.default;
  });
  const messages: Messages<T> = {
    get(lang) {
      inUse.add(messages);
      return load(lang);
    },
  };
  return messages;
}

/** The texts something on the page has asked for. */
const inUse = new Set<Messages<unknown>>();

/**
 * Fetches a language for everything that is in use. Switching to a language
 * whose texts cannot be fetched would take the page down, and unsaved work with it.
 */
export function loadLanguage(lang: Lang): Promise<unknown> {
  forgetFailures();
  return attempt(async () => {
    // Until nothing is missing: while the first ones are on their way, the person may open a tool and start working in it.
    for (let here = 0; here < inUse.size;) {
      here = inUse.size;
      await Promise.all([...inUse].map((messages) => messages.get(lang)));
    }
  }, () => loadLanguage(lang));
}

/** Suspends until the texts are here. */
export function useMessages<T>(messages: Messages<T>): T {
  return use(messages.get(useLang()));
}

/** Picks the word form for a number by the rules of the language, for example 1 страница, 2 страницы, 5 страниц. */
export function plural(lang: Lang, count: number, forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }): string {
  let rules = pluralRules.get(lang);
  if (!rules) pluralRules.set(lang, (rules = new Intl.PluralRules(lang)));
  return forms[rules.select(count)] ?? forms.other;
}

const pluralRules = new Map<Lang, Intl.PluralRules>();
