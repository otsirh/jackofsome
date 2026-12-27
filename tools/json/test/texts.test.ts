import { kitMessages, LANGS, type Lang } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { messages } from '../src/messages.ts';

test.each(Object.keys(LANGS) as Lang[])('the notes call the buttons as they are called in %s', async (lang) => {
  const [{ beginning, mark, download }, { copy }] = await Promise.all([messages.get(lang), kitMessages.get(lang)]);
  for (const note of [beginning, mark]) for (const name of [copy, download]) expect(note).toMatch(new RegExp(`[“„«「]\u00a0?${name}\u00a0?[”“»」]`));
});
