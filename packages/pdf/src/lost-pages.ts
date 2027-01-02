import { relist } from './page-tree.ts';
import { loadAsItIs, save, type Reading } from './write.ts';

/**
 * A copy of a file in which pdf.js does not find every page, with a list of those that are there. It takes a library that
 * opening a file can do without, so this is fetched only if a file needs it. The copy has no lock any more.
 */
export async function mendList(bytes: Uint8Array, password: string | null, givenUp?: AbortSignal): Promise<{ bytes: Uint8Array; lacksPages: boolean }> {
  const listed = await relisted(bytes, password, { givenUp });
  // The list of contents may lead astray. If that kept it from the first page or the last one, pdf.js would look through the
  // file. For a page between them it does not. One that is only not there stays away: somebody may have taken it out.
  const found = listed.isAstray ? await relisted(bytes, password, { isListWrong: true, givenUp }).catch(() => null) : null;
  const { doc, lacksPages } = found && found.found > listed.found ? found : listed;
  // If there are none, pdf-lib would put an empty one in.
  return { bytes: await save(doc, { addDefaultPage: false }), lacksPages };
}

async function relisted(bytes: Uint8Array, password: string | null, how: Reading) {
  const doc = await loadAsItIs(bytes, password, how);
  return { doc, ...relist(doc) };
}
