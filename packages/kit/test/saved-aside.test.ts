import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { downloadBlob, finishedFile } from '../src/files.ts';

// How a file gets to the other place, and how that is cleared, is for `blobs.test.ts`. Here it is on its way from there to the person.

/** The folders in the place that a browser keeps for the files of a site. */
let folders: string[];

beforeEach(() => {
  vi.useFakeTimers();
  folders = [];
  const RealBlob = Blob;
  /** As in Chromium where there is no room: a file is made all the same, and nothing can be read from it. */
  vi.stubGlobal('Blob', class extends RealBlob {
    override slice = () => Object.assign(new RealBlob(), { arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')) });
  });
  vi.stubGlobal('ArrayBuffer', class {
    constructor() {
      throw new RangeError('Array buffer allocation failed');
    }
  });
  const entry = { createWritable: async () => ({ async write() {}, async close() {} }), getFile: async () => new RealBlob(['signed']) };
  vi.stubGlobal('navigator', {
    userAgent: '', userAgentData: {},
    storage: {
      getDirectory: async () => ({
        getDirectoryHandle: async (name: string) => (folders.push(name), { getFileHandle: async () => entry }),
        removeEntry: async (name: string) => void (folders = folders.filter((other) => other !== name)),
      }),
    },
    locks: { request: (_: string, act: () => Promise<unknown>) => Promise.resolve().then(act) },
  });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { createElement: () => ({ click() {} }) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a file that was put aside is there for a minute after it was handed over, also if the page is left by then', async () => {
  const leave = () => {
    window.dispatchEvent(new Event('pagehide'));
    return vi.advanceTimersByTimeAsync(0);
  };
  const making = finishedFile(['signed'], 'application/pdf');
  await vi.advanceTimersByTimeAsync(20_000);
  void downloadBlob((await making)!, 'contract-signed.pdf');
  await vi.advanceTimersByTimeAsync(59_999);
  await leave();
  expect(folders).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  await leave();
  expect(folders).toEqual([]);
});
