import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const filesWith = (text: RegExp) => (
  globSync('{apps,packages,tools}/*/src/**/*.{ts,tsx,css}', { cwd: root }).filter((file) => text.test(readFileSync(resolve(root, file), 'utf8')))
);

test('nothing scrolls smoothly past the kit, or it would also for people who get sick from it', () => {
  expect(filesWith(/'smooth'|scroll-behavior/)).toEqual(['packages/kit/src/bringIntoView.ts']);
});

test('nothing but the kit has an animation: transitions are switched off for those people, and this would not be', () => {
  expect(filesWith(/@keyframes|\banimation:|\.animate\(/)).toEqual(['packages/kit/src/tokens.css']);
});
