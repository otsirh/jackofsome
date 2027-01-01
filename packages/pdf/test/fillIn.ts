import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// @ts-expect-error pdf.js does not say what is in this part of it.
import { QuickJSSandbox } from 'pdfjs-dist/legacy/build/pdf.sandbox.mjs';

/** Where pdf.js has the program that runs the scripts of a form, as Firefox does. */
const programs = new URL('../../../node_modules/pdfjs-dist/wasm/', import.meta.url);

/**
 * What the fields of a form say once somebody has typed something into some of them, one after the other, and the scripts of
 * the form have done their work. A button is pressed by typing nothing into it. Of each field by its name.
 */
export async function fillIn(bytes: Uint8Array, typed: [name: string, text?: string][]): Promise<Record<string, string>> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const [objects, calculationOrder, actions] = await Promise.all([doc.getFieldObjects(), doc.getCalculationOrderIds(), doc.getJSActions()]);
  const fields = [...(objects ?? []) as Iterable<[string, { id: string; value: unknown }[]]>].flatMap(([name, all]) => all.map((field) => ({ ...field, name })));
  const said = new Map(fields.map(({ name, value }) => [name, value]));

  // It is made for a browser.
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval, console, URL, CustomEvent });
  window.addEventListener('updatefromsandbox', (event) => {
    const { id, value } = (event as CustomEvent<{ id?: string; value?: unknown }>).detail;
    const field = fields.find((one) => one.id === id);
    if (field && value !== undefined) said.set(field.name, value as string);
  });
  const { fetch } = globalThis;
  Object.assign(globalThis, { window, fetch: async (url: string) => new Response(await readFile(new URL(url)), { headers: { 'Content-Type': 'application/wasm' } }) });
  const sandbox = await QuickJSSandbox(programs.href);
  Object.assign(globalThis, { fetch });

  sandbox.create({ objects, calculationOrder, appInfo: { platform: 'test', language: 'en' }, docInfo: { actions } });
  sandbox.dispatchEvent({ id: 'doc', name: 'Open' });
  for (const [name, text] of typed) {
    const { id } = fields.find((field) => field.name === name)!;
    if (text === undefined) sandbox.dispatchEvent({ id, name: 'Mouse Up' });
    else sandbox.dispatchEvent({ id, name: 'Keystroke', value: text, change: '', willCommit: true, commitKey: 1, selStart: text.length, selEnd: text.length });
    if (text !== undefined) said.set(name, text);
  }
  sandbox.nukeSandbox();
  return Object.fromEntries([...said].map(([name, value]) => [name, String(value ?? '')]));
}
