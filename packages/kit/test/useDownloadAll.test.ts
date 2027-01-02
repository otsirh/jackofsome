import { setImmediate as turn } from 'node:timers/promises';
import { afterEach, expect, test, vi } from 'vitest';
import { useDownloadAll } from '../src/useDownloadAll.ts';
import { runHook } from './hook.ts';

afterEach(() => void vi.unstubAllGlobals());

test.each([
  ['a file', ['one.jpg']],
  ['several files', ['one.jpg', 'two.jpg']],
])('whoever closes the share sheet does not have %s, and is not told later on what is not in there', async (_, names) => {
  const outcomes = ['AbortError', 'taken'];
  vi.stubGlobal('navigator', {
    userAgent: '', canShare: () => true,
    async share() {
      const outcome = outcomes.shift();
      if (outcome !== 'taken') throw new DOMException('', outcome);
    },
  });
  const tool = runHook((contents: string) => useDownloadAll('images.zip', contents), 'small' as string);
  const share = async () => {
    await tool.now.downloadAll(names.map((name) => ({ name, blob: new Blob([name]) })), 'share');
    await turn();
  };
  await share();
  tool.again('large');
  expect(tool.now.made).toBeNull();

  await share();
  tool.again('large');
  expect(tool.now.made).toMatchObject({ isUpToDate: true });
  tool.again('small');
  expect(tool.now.made).toMatchObject({ isUpToDate: false });
  expect(outcomes).toEqual([]);
});
