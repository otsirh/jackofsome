import { useState } from 'react';
import { downloadBlob, uniqueNames } from './files.ts';
import { zip } from './zip.ts';

/**
 * For the button that hands over all that a tool has made: a single file as it is, and several in an archive of this name.
 * That takes a moment, and the browser may not have the room for it.
 */
export function useDownloadAll(archive: string) {
  const [packing, setPacking] = useState(false);
  const [failed, setFailed] = useState(false);
  /** `madeFrom` stays the same for as long as the files do, see `downloadBlob()`. */
  const downloadAll = async (files: { name: string; blob: Blob }[], madeFrom: unknown) => {
    setFailed(false);
    if (files.length === 1) return downloadBlob(files[0]!.blob, files[0]!.name);
    setPacking(true);
    try {
      const names = uniqueNames(files.map(({ name }) => name));
      downloadBlob(await zip(files.map(({ blob }, index) => ({ name: names[index]!, blob }))), archive, madeFrom);
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      setPacking(false);
    }
  };
  return { packing, failed, downloadAll };
}
