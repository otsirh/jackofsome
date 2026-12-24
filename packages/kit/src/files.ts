export function downloadBytes(bytes: Uint8Array, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Safari reads the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

const EXTENSION_TYPES: Record<string, string> = { pdf: 'application/pdf' };

/** The file's MIME type, falling back to its extension: some systems report none. */
export function fileType(file: File): string {
  return file.type || EXTENSION_TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] || '';
}
