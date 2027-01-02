import type { TestFile } from '../files.ts';
import { rawPdf, stream, type Stream } from './rawPdf.ts';

/** What runs in a field, by the names that a file has for it. */
interface Scripts {
  /** Looks at what is typed. */
  K?: string;
  /** Looks at what the field is about to hold. */
  V?: string;
  /** Writes it the way it should look. */
  F?: string;
  /** Works it out. Such a field is one of the totals, which come in the order in which they are given. */
  C?: string;
  /** For a click, and for when the field is left. */
  U?: string;
  Bl?: string;
}

export interface ScriptedField {
  value?: string;
  /** What the file shows of it, if that is not the value. */
  look?: string;
  scripts?: Scripts;
  /** Nobody is to write into it. */
  isLocked?: boolean;
  isHidden?: boolean;
  /** This is a box to tick, and stands for this when it is on. */
  on?: string;
  /** This is a list of these. Something else can be written into it too. */
  options?: string[];
  /** Some programs write that into a single one of its places, and that can be the `last`. */
  isPassword?: boolean | 'last';
  /** In how many places it stands, one beside the other. */
  places?: number;
}

/** The bit in the flags of a field that is for a password. */
const PASSWORD = 1 << 13;

const escaped = (text: string) => `(${text.replace(/[\\()]/g, '\\$&')})`;
const script = (code: string) => `<< /S /JavaScript /JS ${escaped(code)} >>`;

/**
 * A form with scripts, as it comes from Acrobat. Each field is a line of its own on a page of 400 by 600 points: the first one
 * 560 points above the lower edge, the next ones each 30 points below. They are 20 points high, and begin 100 points from the
 * left. What only scripts fill in has the grey ground #e0e0e0. `document` runs when the form is opened.
 */
export function scriptedForm(name: string, fields: Record<string, ScriptedField>, { document, more = '' }: { document?: string; more?: string } = {}): TestFile {
  const objects: Record<number, string | Stream> = {
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  };
  let next = 5;
  const add = (object: string | Stream) => {
    objects[next] = object;
    return next++;
  };
  const drawing = (commands: string) => add(stream(commands, '/Type /XObject /Subtype /Form /BBox [0 0 90 20] /Resources << /Font << /Helv 4 0 R >> >>'));
  const listed: number[] = [];
  const placed: number[] = [];
  const totals: number[] = [];
  Object.entries(fields).forEach(([title, { value, look = value, scripts = {}, isLocked, isHidden, on, options, isPassword, places = 1 }], index) => {
    const flags = (isLocked ? 1 : 0) + (isPassword === true ? PASSWORD : 0) + (options ? (1 << 17) + (1 << 18) : 0);
    const own = [
      `/T ${escaped(title)} /FT /${on ? 'Btn' : options ? 'Ch' : 'Tx'} /Ff ${flags}`,
      !on && '/DA (/Helv 12 Tf 0 g)',
      options && `/Opt [${options.map(escaped).join(' ')}]`,
      value !== undefined && (on ? `/V /${value}` : `/V ${escaped(value)}`),
      Object.keys(scripts).length > 0 && `/AA << ${Object.entries(scripts).map(([event, code]) => `/${event} ${script(code)}`).join(' ')} >>`,
    ].filter(Boolean).join(' ');
    const ground = isLocked ? '0.878 g 0 0 90 20 re f ' : '';
    const place = (at: number) => {
      const left = 100 + 100 * at;
      const shown = on
        ? `/AS /${value ?? 'Off'} /AP << /N << /${on} ${drawing('0 g 4 4 12 12 re f')} 0 R /Off ${drawing('q Q')} 0 R >> >>`
        : look !== undefined && `/AP << /N ${drawing(`${ground}/Tx BMC q BT /Helv 12 Tf 0 g 2 5.5 Td ${escaped(look)} Tj ET Q EMC`)} 0 R >>`;
      const top = 560 - 30 * index;
      return `/Type /Annot /Subtype /Widget /F ${isHidden ? 2 : 4} /Rect [${left} ${top} ${left + (on ? 20 : 90)} ${top + 20}] ${shown || ''}`;
    };
    let field: number;
    if (places === 1) {
      field = add(`<< ${own} ${place(0)} >>`);
      placed.push(field);
    } else {
      field = add('');
      const kids = Array.from({ length: places }, (_, at) => add(`<< /Parent ${field} 0 R ${isPassword === 'last' && at === places - 1 ? `/Ff ${PASSWORD} ` : ''}${place(at)} >>`));
      objects[field] = `<< ${own} /Kids [${kids.map((kid) => `${kid} 0 R`).join(' ')}] >>`;
      placed.push(...kids);
    }
    listed.push(field);
    if (scripts.C) totals.push(field);
  });
  const refs = (numbers: number[]) => `[${numbers.map((number) => `${number} 0 R`).join(' ')}]`;
  const names = document === undefined ? '' : `/Names << /JavaScript << /Names [(start) ${script(document)}] >> >>`;
  objects[1] = `<< /Type /Catalog /Pages 2 0 R ${names} /AcroForm << /Fields ${refs(listed)} ${totals.length > 0 ? `/CO ${refs(totals)}` : ''}
    /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 4 0 R >> >> ${more} >> >>`;
  objects[3] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Resources << >> /Annots ${refs(placed)} >>`;
  return rawPdf(name, objects);
}

/** An invoice of two lines, each with its amount, and with the sum, the tax on it and the total. Nobody can write into those. */
export function invoice(name = 'invoice.pdf', given: Partial<Record<'quantity' | 'price' | 'quantity2' | 'price2', string>> = {}): TestFile {
  const money = { K: 'AFNumber_Keystroke(2, 0, 0, 0, "", true);', F: 'AFNumber_Format(2, 0, 0, 0, "", true);' };
  const worked = (C: string): ScriptedField => ({ isLocked: true, scripts: { ...money, C } });
  const input = (title: keyof typeof given, scripts?: Scripts): ScriptedField => ({ value: given[title], scripts });
  return scriptedForm(name, {
    quantity: input('quantity'), price: input('price', money), amount: worked('AFSimple_Calculate("PRD", new Array("quantity", "price"));'),
    quantity2: input('quantity2'), price2: input('price2', money), amount2: worked('AFSimple_Calculate("PRD", new Array("quantity2", "price2"));'),
    total: worked('AFSimple_Calculate("SUM", new Array("amount", "amount2"));'),
    vat: worked('event.value = AFMakeNumber(getField("total").value) * 0.2;'),
    all: worked('event.value = this.getField("total").value + this.getField("vat").value;'),
  });
}
