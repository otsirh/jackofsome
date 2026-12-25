import { createElement, Suspense } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { defineMessages, loadLanguage, plural, useMessages } from '../src/i18n.ts';
import { LoadError } from '../src/loading.ts';

const texts = (value: string) => async () => ({ default: value });

test('a language is fetched for everything in use before the page turns to it', async () => {
  const asked: string[] = [];
  const make = (name: string) => defineMessages({
    './locales/en.ts': texts(name),
    './locales/bg.ts': async () => {
      asked.push(name);
      return { default: name };
    },
  });
  const [used] = [make('used'), make('not yet')];
  await used.get('en');
  await loadLanguage('bg');
  expect(asked).toEqual(['used']);
});

test('the texts that a tool brings along are fetched with its own, in every language it turns to', async () => {
  const asked: string[] = [];
  const shared = defineMessages(Object.fromEntries((['en', 'bg'] as const).map((lang) => [`./locales/${lang}.ts`, async () => {
    asked.push(lang);
    return { default: 'shared' };
  }])));
  const tool = defineMessages({ './locales/en.ts': texts('Hello'), './locales/bg.ts': texts('Здравей') }, shared);
  await expect(tool.get('en')).resolves.toBe('Hello');
  expect(asked).toEqual(['en']);
  await loadLanguage('bg');
  expect(asked).toEqual(['en', 'bg']);
});

test('a tool that is opened while a language is on its way has it as well by the time the page turns to it', async () => {
  let arrive = () => {};
  const slow = new Promise<{ default: string }>((resolve) => (arrive = () => resolve({ default: 'Здравей' })));
  const page = defineMessages({ './locales/en.ts': texts('Hello'), './locales/bg.ts': () => slow });
  const fetched = vi.fn(texts('Инструмент'));
  const tool = defineMessages({ './locales/en.ts': texts('Tool'), './locales/bg.ts': fetched });
  await page.get('en');
  const language = loadLanguage('bg');
  await tool.get('en');
  arrive();
  await language;
  expect(fetched).toHaveBeenCalledOnce();
});

test('a dialog whose texts are here opens at once, and does not take the tool off the screen for a moment', async () => {
  const messages = defineMessages({ './locales/en.ts': texts('Your signature'), './locales/bg.ts': texts('Твоят подпис') });
  // The tool has had them fetched, but nothing that is on the screen shows them yet.
  await messages.get('en');
  const Dialog = () => useMessages(messages);
  const tool = createElement(Suspense, { fallback: 'nothing' }, 'the work, and over it: ', createElement(Dialog));
  expect(renderToStaticMarkup(tool)).toBe('the work, and over it: Your signature');
});

test('texts that could not be fetched are asked for again, but not at once', async () => {
  vi.useFakeTimers();
  try {
    let online = false;
    const messages = defineMessages({
      './locales/en.ts': async () => {
        if (!online) throw new Error('offline');
        return { default: 'Hello' };
      },
      './locales/bg.ts': texts('Здравей'),
    });
    const failed = messages.get('en');
    await expect(failed).rejects.toThrow('offline');
    online = true;
    // React asks again the moment a load fails. A new attempt each time would never end.
    expect(messages.get('en')).toBe(failed);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(messages.get('en')).resolves.toBe('Hello');
  } finally {
    vi.useRealTimers();
  }
});

test('a language that could not be fetched is asked for at once when it is chosen again', async () => {
  let online = false;
  const bulgarian = async () => {
    if (!online) throw new Error('offline');
    return { default: 'Здравей' };
  };
  const messages = defineMessages({ './locales/en.ts': texts('Hello'), './locales/bg.ts': bulgarian });
  await messages.get('en');
  await expect(loadLanguage('bg')).rejects.toBeInstanceOf(LoadError);
  online = true;
  await loadLanguage('bg');
  await expect(messages.get('bg')).resolves.toBe('Здравей');
});

test('word forms follow the rules of the language', () => {
  const pages = (lang: 'ru' | 'en', count: number) => plural(lang, count, { one: 'страница', few: 'страницы', other: 'страниц' });
  expect([1, 2, 5, 21, 22, 25].map((count) => pages('ru', count))).toEqual(['страница', 'страницы', 'страниц', 'страница', 'страницы', 'страниц']);
  expect(pages('en', 2)).toBe('страниц');
});
