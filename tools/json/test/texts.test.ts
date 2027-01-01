import { kitMessages, LANGS, type Lang } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { messages } from '../src/messages.ts';

test.each(Object.keys(LANGS) as Lang[])('the notes call the buttons as they are called in %s', async (lang) => {
  const [{ beginning, mark, encoding, download }, { copy }] = await Promise.all([messages.get(lang), kitMessages.get(lang)]);
  const called = (name: string) => new RegExp(`[“„«「]\u00a0?${name}\u00a0?[”“»」]`);
  for (const note of [beginning, mark]) for (const name of [copy, download]) expect(note).toMatch(called(name));
  expect(encoding('Windows-1251')).toMatch(called(download));
});
