import { LANGS } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { builtIn } from '../src/builtIn.ts';

test.each(Object.keys(LANGS))('what the site says when nothing can be fetched is there in %s', (lang) => {
  const texts = builtIn[lang as keyof typeof LANGS];
  expect(Object.keys(texts)).toEqual(Object.keys(builtIn.en));
  for (const text of Object.values(texts)) expect(text.trim()).not.toBe('');
});
