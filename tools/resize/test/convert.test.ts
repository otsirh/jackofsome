import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { jpeg, png, pngAlone, pngFrame, pngFrameHead, pngFrames, pngRemark } from '../../../packages/image/test/files.ts';
import { pageIn } from '../../../packages/image/test/page.ts';
import { convert, type Settings } from '../src/convert.ts';

const settings: Settings = { type: 'image/jpeg', maxBytes: null, maxSide: null };

beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Something that comes only when the test says so. */
function onItsWay<T>(thing: T) {
  let come!: () => void;
  const here = new Promise<T>((resolve) => (come = () => resolve(thing)));
  return { here, come };
}

/** Gives the photo up, and says how that ends. */
async function giveUp(file: File) {
  const stop = new AbortController();
  const work = convert(file, settings, true, stop.signal);
  const end = work.then(() => 'made', (error: unknown) => (error === stop.signal.reason ? 'given up' : error));
  stop.abort();
  await vi.advanceTimersByTimeAsync(3000);
  return Promise.race([end, 'nothing yet']);
}

test('a photo that is given up before it comes ends the wait for it, and is not opened if it comes after all', async () => {
  const open = vi.fn();
  vi.stubGlobal('createImageBitmap', open);
  const { here, come } = onItsWay(new ArrayBuffer(5));
  const file = Object.assign(new File(['photo'], 'far.jpg'), { arrayBuffer: () => here });
  expect(await giveUp(file)).toBe('given up');

  come();
  await new Promise((resolve) => setImmediate(resolve));
  // By now another one is being worked on, and there may be no room for the pixels of both.
  expect(open).not.toHaveBeenCalled();
});

test('a photo that opens only after it was given up lets go of its pixels at once', async () => {
  const close = vi.fn();
  const { here, come } = onItsWay({ width: 8000, height: 6000, close });
  const open = vi.fn(() => here);
  vi.stubGlobal('createImageBitmap', open);
  const stop = new AbortController();
  const work = convert(new File(['photo'], 'large.jpg'), settings, true, stop.signal);
  await vi.waitFor(() => expect(open).toHaveBeenCalled());
  stop.abort();
  come();
  await expect(work).rejects.toBe(stop.signal.reason);
  expect(close).toHaveBeenCalled();
});

describe('in a browser', () => {
  const { signal } = new AbortController();
  /** Pictures that were opened and not closed again. */
  let open: number;
  /** One that opens every file as a picture of this size, has room for this many pixels on a canvas, and packs every one into so many bytes. */
  function browser({ width, height, room, bytes = 5000 }: { width: number; height: number; room?: number; bytes?: number }) {
    open = 0;
    const { canvas } = pageIn((drawn) => drawn, room);
    vi.spyOn(Object.getPrototypeOf(canvas) as HTMLCanvasElement, 'toBlob').mockImplementation((done, type) => done(new Blob([new Uint8Array(bytes)], { type })));
    vi.stubGlobal('createImageBitmap', async () => {
      open++;
      return { width, height, close: () => void open-- };
    });
  }
  const notes = { before: [pngRemark('Anna')] };
  const light = new File([png(notes)], 'light.png');
  const asPng: Settings = { ...settings, type: 'image/png' };

  test('a picture that it has no room for comes out as large as any browser draws it, and it is said why', async () => {
    browser({ width: 8000, height: 6000, room: 4096 * 4096 });
    const photo = new File([jpeg()], 'photo.jpg');
    const { original, result, capped } = await convert(photo, { ...settings, type: 'image/webp' }, false, signal);
    expect(original).toEqual({ width: 8000, height: 6000 });
    expect(result!.size).toEqual({ width: 4729, height: 3547 });
    expect(capped).toBe(true);
  });

  test('that is not why if it has room, or if the limit asks for a smaller one still', async () => {
    const photo = new File([jpeg()], 'photo.jpg');
    browser({ width: 8000, height: 6000 });
    expect(await convert(photo, { ...settings, type: 'image/webp' }, false, signal)).toMatchObject({ result: { size: { width: 8000, height: 6000 } }, capped: false });
    browser({ width: 8000, height: 6000, room: 4096 * 4096 });
    const { result, capped } = await convert(photo, { ...settings, type: 'image/webp', maxBytes: 4000 }, false, signal);
    expect(result!.size.width).toBeLessThan(4729);
    expect(capped).toBe(false);
  });

  test('a picture is closed when it is done, and also if that fails', async () => {
    browser({ width: 40, height: 30 });
    await convert(light, settings, true, signal);
    await convert(light, asPng, true, signal);
    expect(open).toBe(0);

    vi.spyOn(globalThis.document, 'createElement').mockImplementation(() => {
      throw new Error('Something unheard of');
    });
    await expect(convert(light, settings, false, signal)).rejects.toThrow('Something unheard of');
    expect(open).toBe(0);
  });

  test('a picture that would only get heavier is taken out of its file, without what else is in there', async () => {
    browser({ width: 40, height: 30 });
    const { result, capped } = await convert(light, asPng, false, signal);
    expect(new Uint8Array(await result!.blob.arrayBuffer())).toEqual(pngAlone());
    expect(result).toMatchObject({ blob: { type: 'image/png' }, size: { width: 40, height: 30 } });
    expect(capped).toBe(false);
  });

  test('so is one that there is no room to draw, if it is within the limit', async () => {
    // It is compared in parts, each of a million pixels, and for those there is room.
    const size = { width: 1500, height: 1000 };
    browser({ ...size, room: 1_200_000 });
    expect(await convert(light, { ...asPng, maxBytes: 4000 }, false, signal)).toMatchObject({ result: { blob: { size: pngAlone().length }, size }, capped: false });
    expect((await convert(light, { ...asPng, maxBytes: 3000 }, false, signal)).result).toBeNull();
  });

  test.each<[string, Settings, File]>([
    ['is to be in another format', { ...settings, type: 'image/webp' }, light],
    ['is to be smaller', { ...asPng, maxSide: 39 }, light],
    ['moves', asPng, new File([png({ before: [pngFrames(2), pngFrameHead()], after: [pngFrame()] })], 'moves.png')],
  ])('one that %s is drawn', async (_, wanted, file) => {
    browser({ width: 40, height: 30 });
    const { result } = await convert(file, wanted, false, signal);
    expect(result!.blob.size).toBe(5000);
  });
});
