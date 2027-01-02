import { safeSize, type Size } from '@jackofsome/image';
import { crc32, toolStorage } from '@jackofsome/kit';
import type { Signature } from './image.ts';

const storage = toolStorage('pdf-sign');

/**
 * Kept only if the user asks for it, and only in this browser. Null if there is none, or none that is whole:
 * what lies in a storage can be damaged there, or be put there by something else.
 */
export const loadSignature = (): Signature | null => read(storage.get('signature'));

/** Calls `act` with the signature that is kept now, or null, whenever another tab has changed that. Returns how to stop it. */
export const watchSignature = (act: (signature: Signature | null) => void): (() => void) =>
  storage.watch('signature', (kept) => act(read(kept)));

function read(kept: string | null): Signature | null {
  try {
    const { src } = JSON.parse(kept ?? 'null') as Signature;
    // Not the size written next to it: the picture has its own.
    return { src, ...sizeOfPng(src) };
  } catch {
    return null;
  }
}

/** Whether the user has asked for a signature to be kept, even if it is damaged by now. */
export function isRemembered(): boolean {
  return storage.get('signature') !== null;
}

/** Returns false if the browser has no room for the signature or does not let the page keep it. */
export const saveSignature = (signature: Signature): boolean => storage.set('signature', JSON.stringify(signature));

export const forgetSignature = (): void => storage.remove('signature');

const ADDRESS = 'data:image/png;base64,';
/** What every PNG starts with. */
const HEADING = '\x89PNG\r\n\x1a\n';

/**
 * The size of the PNG in this address, from the picture itself. Throws if it is not exactly as it was written, which
 * its checksums tell. Whether it opens says little: browsers show a damaged picture as well as they can, and pdf-lib
 * looks at no checksum and writes a garbled one into the file.
 */
function sizeOfPng(src: string): Size {
  const text = atob(src.slice(ADDRESS.length));
  // A browser passes over a line break in an address. pdf-lib takes it for a letter.
  if (src !== ADDRESS + btoa(text) || !text.startsWith(HEADING)) throw new Error('Not a PNG');
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < bytes.length; index++) bytes[index] = text.charCodeAt(index);

  const view = new DataView(bytes.buffer);
  let size: Size = { width: 0, height: 0 };
  let at = HEADING.length;
  let name: string;
  // A PNG is made of parts: the length of the content, a name, the content, and the checksum of the last two.
  do {
    const content = at + 8;
    const end = content + view.getUint32(at);
    if (crc32(bytes.subarray(at + 4, end)) !== view.getUint32(end)) throw new Error('A damaged PNG');
    name = text.slice(at + 4, content);
    if (name === 'IHDR') size = { width: view.getUint32(content), height: view.getUint32(content + 4) };
    at = end + 4;
  } while (name !== 'IEND');
  // pdf-lib believes any size, and would keep the tab busy with a made up one for so long that the work in it is lost.
  const { width, height } = safeSize(size);
  if (width !== size.width || height !== size.height) throw new Error('No browser draws a picture of this size');
  return size;
}
