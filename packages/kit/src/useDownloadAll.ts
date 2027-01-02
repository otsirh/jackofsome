import { useEffect, useRef, useState } from 'react';
import { downloadBlob, saysNoRoom, shareFiles, uniqueNames, type Way } from './files.ts';
import { useUpToDate } from './shareSheet.ts';
import { zip } from './zip.ts';

interface Finished {
  name: string;
  blob: Blob;
}

/**
 * For the button that hands over all that a tool has made: a single file as it is, and several in an archive of this name.
 * That takes a moment, and the browser may not have the room for it. Whoever leaves the tool meanwhile gives it up. Several
 * that are shared go as they are, and the system may refuse that.
 *
 * `contents` says in short what goes into it: which files, and what they were made with. With the same contents it is the
 * same archive, see `downloadBlob()`. `made` is about the last one that the person has got, and is for an `<Outdated>`.
 */
export function useDownloadAll(archive: string, contents: string) {
  const [packing, setPacking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState<{ contents: string; key: string } | null>(null);
  const making = useRef<AbortController>(null);
  useEffect(() => () => making.current?.abort(), []);
  const isUpToDate = useUpToDate(contents);
  /** The files may still be on their way, if something has to be looked at first. */
  const downloadAll = async (files: Finished[] | Promise<Finished[]>, way: Way) => {
    const { signal } = (making.current = new AbortController());
    const finish = (isTaken: boolean) => isTaken && setMade({ contents, key: crypto.randomUUID() });
    setFailed(false);
    setMade(null);
    // What is here and needs no archive is handed over before anything on the page could change.
    setPacking(!Array.isArray(files) || (files.length > 1 && way === 'download'));
    try {
      const all = await files;
      signal.throwIfAborted();
      if (all.length === 1) return void downloadBlob(all[0]!.blob, all[0]!.name, undefined, isUpToDate, way).then(finish);
      const names = uniqueNames(all.map(({ name }) => name));
      const named = all.map(({ blob }, index) => ({ name: names[index]!, blob }));
      if (way === 'share') {
        // The sheet stays open for as long as the person likes.
        setPacking(false);
        finish(await shareFiles(named, archive, contents));
      } else void downloadBlob(await zip(named, new Date(), signal), archive, contents, isUpToDate).then(finish);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      if (!saysNoRoom(error)) setFailed(true);
    } finally {
      setPacking(false);
    }
  };
  return { packing, failed, made: made && { key: made.key, isUpToDate: made.contents === contents }, downloadAll };
}
