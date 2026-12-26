import { useEffect, useRef, useState } from 'react';
import { downloadBlob, uniqueNames } from './files.ts';
import { useUpToDate } from './shareSheet.ts';
import { zip } from './zip.ts';

interface Finished {
  name: string;
  blob: Blob;
}

/**
 * For the button that hands over all that a tool has made: a single file as it is, and several in an archive of this name.
 * That takes a moment, and the browser may not have the room for it. Whoever leaves the tool meanwhile gives it up.
 *
 * `madeFrom` stays the same for as long as the files and the settings that they are made with do, see `downloadBlob()`.
 */
export function useDownloadAll(archive: string, madeFrom: unknown) {
  const [packing, setPacking] = useState(false);
  const [failed, setFailed] = useState(false);
  const making = useRef<AbortController>(null);
  useEffect(() => () => making.current?.abort(), []);
  const isUpToDate = useUpToDate(madeFrom);
  /** The files may still be on their way, if something has to be looked at first. */
  const downloadAll = async (files: Finished[] | Promise<Finished[]>) => {
    const { signal } = (making.current = new AbortController());
    setFailed(false);
    // A single one that is here is handed over before anything on the page could change.
    setPacking(!Array.isArray(files) || files.length > 1);
    try {
      const all = await files;
      signal.throwIfAborted();
      if (all.length === 1) return void downloadBlob(all[0]!.blob, all[0]!.name, undefined, isUpToDate);
      const names = uniqueNames(all.map(({ name }) => name));
      void downloadBlob(await zip(all.map(({ blob }, index) => ({ name: names[index]!, blob })), new Date(), signal), archive, madeFrom, isUpToDate);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      setFailed(true);
    } finally {
      setPacking(false);
    }
  };
  return { packing, failed, downloadAll };
}
