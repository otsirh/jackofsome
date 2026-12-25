import { LANGS, splitUnit, type Lang } from '@jackofsome/kit';
import { expect, test } from 'vitest';

test.each(Object.keys(LANGS) as Lang[])('the longest side can be typed with its unit as the form calls it in %s', async (lang) => {
  const { default: texts } = await import(`../src/locales/${lang}.ts`);
  expect(splitUnit(`1600 ${texts.pixels}`, 'px')).toEqual({ number: '1600', unit: 'px' });
});
