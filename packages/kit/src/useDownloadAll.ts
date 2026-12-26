import { useState } from 'react';
import { downloadBlob, uniqueNames } from './files.ts';
import { zip } from './zip.ts';

interface Finished {
  name: string;
  blob: Blob;
}

/**
 * For the button that hands over all that a tool has made: a single file as it is, and several in an archive of this name.
 * That takes a moment, and the browser may not have the room for it.
 */
export function useDownloadAll(archive: string) {
  const [packing, setPacking] = useState(false);
  const [failed, setFailed] = useState(false);
  /**
   * The files may still be on their way, if something has to be looked at first. `madeFrom` stays the same for as long as
   * they do, see `downloadBlob()`.
   */
  const downloadAll = async (files: Finished[] | Promise<Finished[]>, madeFrom: unknown) => {
    setFailed(false);
    // A single one that is here is handed over before anything on the page could change.
    setPacking(!Array.isArray(files) || files.length > 1);
    try {
      const all = await files;
      if (all.length === 1) return downloadBlob(all[0]!.blob, all[0]!.name);
      const names = uniqueNames(all.map(({ name }) => name));
      downloadBlob(await zip(all.map(({ blob }, index) => ({ name: names[index]!, blob }))), archive, madeFrom);
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      setPacking(false);
    }
  };
  return { packing, failed, downloadAll };
}
