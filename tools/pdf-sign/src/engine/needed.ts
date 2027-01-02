import { plainText } from './characters.ts';
import { optionFor } from './read.ts';
import { compose, fontOrder, inRange, SIGN, type FontId } from './scripts.ts';
import type { FieldValues, Item, Widget, WrittenField } from './types.ts';

/*
 * What the export is going to need, told while the person is still at work, so that it can be fetched before the
 * connection goes away. `TextWriter.prepare` comes to the same answer, but only with the fonts in its hands. A test
 * holds the two together.
 */

/** Every text that would be drawn into the file if it was saved now. For `looks` see `ExportInput`. */
export function writtenTexts(
  form: { widgets: Widget[]; redrawn: WrittenField[] }, items: Item[], changes: FieldValues, looks: Readonly<Record<string, string>> = {},
): string[] {
  const texts = items.flatMap((item) => (item.kind === 'text' ? [item.text] : []));
  for (const widget of form.widgets) {
    const value = changes[widget.field];
    if (value === undefined) continue;
    if (widget.kind === 'text') texts.push(looks[widget.field] ?? optionFor(widget, value as string)?.label ?? value as string);
    if (widget.kind === 'choice') {
      const { list, options } = widget;
      texts.push(...(value as string[]).map((chosen) => options.find((option) => option.value === chosen)?.label ?? chosen));
      if (list) texts.push(options.map((option) => option.label).join('\n'));
    }
  }
  if (Object.keys(changes).length === 0) return texts;
  return [...texts, ...form.redrawn.flatMap(({ field, texts }) => (changes[field] === undefined ? looks[field] ?? texts : []))];
}

/**
 * The fonts that these texts need and that are not here yet. `here` has the characters of those that are: if one
 * lacks a character, the next in the order is needed as well.
 */
export function missingFonts(texts: string[], lang: string, here: ReadonlyMap<FontId, ReadonlySet<number>>): FontId[] {
  // Even a file without any text gets the base font.
  const base = here.get('base');
  const missing = new Set<FontId>(base ? [] : ['base']);
  for (const text of texts) {
    const order = fontOrder(text, lang);
    for (const char of new Set(compose(plainText(text)))) {
      const code = char.codePointAt(0)!;
      // A sign waits for the base font, which may have it. A letter does not have to.
      if (base?.has(code) ?? SIGN.test(char)) continue;
      const next = order.find((id) => inRange(id, code) && (id === 'marks' || here.get(id)?.has(code) !== false));
      // The font of marks is never fetched: `marks.ts` makes it.
      if (next && next !== 'marks' && !here.has(next)) missing.add(next);
    }
  }
  return [...missing];
}
