import { expect, test } from 'vitest';
import { iphoneFor } from '../src/simulators.ts';

const devices = (...names: string[]) => ({ supportedDeviceTypes: names.map((name) => ({ name, identifier: name })) });

test.each([
  ['an Xcode that begins with the oldest', ['iPhone 11', 'iPhone 11 Pro', 'iPhone 17', 'iPhone 17e', 'iPhone 18 Pro', 'iPad (A16)'], 'iPhone 17'],
  ['one that begins with the newest', ['iPad (A16)', 'iPhone 18 Pro', 'iPhone 17e', 'iPhone 17', 'iPhone 11 Pro', 'iPhone 11'], 'iPhone 17'],
  ['an iOS that is only for the one that folds', ['iPhone Duo'], 'iPhone Duo'],
])('the site is tried on the newest plain iPhone: %s', (_, names, chosen) => {
  expect(iphoneFor(devices(...names)).name).toBe(chosen);
});
