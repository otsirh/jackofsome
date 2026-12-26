/** A file as the tests pass it around: made by a sample, given to the page, or handed back by it as a download. */
export interface TestFile {
  name: string;
  bytes: Uint8Array;
  /** What the system says the file is. Usually left out, and then it goes by the name, as in most systems. */
  type?: string;
}

const TYPES: Record<string, string> = {
  csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', heic: 'image/heic',
  jpeg: 'image/jpeg', jpg: 'image/jpeg', json: 'application/json', md: 'text/markdown', pdf: 'application/pdf', png: 'image/png',
  svg: 'image/svg+xml', svgz: 'image/svg+xml', txt: 'text/plain', webp: 'image/webp', zip: 'application/zip',
};

export function fileType({ name, type }: TestFile): string {
  return type ?? TYPES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
}

/** A text file, in UTF-8. */
export function textFile(name: string, text: string): TestFile {
  return { name, bytes: new TextEncoder().encode(text) };
}

/** What a text file says. Bytes that are not UTF-8 are an error, not a question mark nobody notices. */
export function textOf({ bytes }: Pick<TestFile, 'bytes'>): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** The same file as Playwright wants it. */
export function toPayload(file: TestFile): { name: string; mimeType: string; buffer: Buffer } {
  return { name: file.name, mimeType: fileType(file), buffer: Buffer.from(file.bytes) };
}

/** Its bytes in the form that Playwright hands over to a page whole. Of a Buffer, which Node often gives, the page would get a list of numbers. */
export const forPage = ({ bytes }: Pick<TestFile, 'bytes'>): Uint8Array => new Uint8Array(bytes);

/** One file or several, wherever a test may give either. */
export const asList = <T>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);
