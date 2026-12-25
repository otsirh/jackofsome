import { toolStorage } from '@jackofsome/kit';
import type { Signature } from './image.ts';

const storage = toolStorage('pdf-sign');

/** Kept only if the user asks for it, and only in this browser. */
export function loadSignature(): Signature | null {
  try {
    const value: unknown = JSON.parse(storage.get('signature') ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const { src, width, height } = value as Partial<Signature>;
    if (typeof src !== 'string' || !src.startsWith('data:image/png;') || !width || !height) return null;
    return { src, width, height };
  } catch {
    return null;
  }
}

export function saveSignature(signature: Signature | null): void {
  if (signature) storage.set('signature', JSON.stringify(signature));
  else storage.remove('signature');
}
