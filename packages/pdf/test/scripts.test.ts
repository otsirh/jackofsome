import { describe, expect, test } from 'vitest';
import { fieldsNamedIn, madeIn, renameFields, usesAnyOf } from '../src/copy/scripts.ts';

/** What Acrobat makes of a formula that somebody typed. */
const formula = '/** BVCALC price*qty EVCALC **/ event.value=AFMakeNumber(getField("price").value)*AFMakeNumber(getField("qty").value)';

describe('the fields that a script reaches for', () => {
  test.each<[script: string, named: string[]]>([
    ['AFSimple_Calculate("SUM", new Array ("price", "post.fee"));', ['price', 'post.fee']],
    ["AFSimple_Calculate('PRD', ['price', 'qty'])", ['price', 'qty']],
    [formula, ['price', 'qty']],
    ['var a = this.getField( "цена" ).value;\nevent.value = a * 2;', ['цена']],
    ['this.resetForm(["price", "qty"]);', ['price', 'qty']],
    ['AFNumber_Format(2, 0, 0, 0, " лв.", false);', []],
    ['event.value = event.target.value + "price";', []],
  ])('are known in %s', (script, named) => {
    expect(fieldsNamedIn(script)).toEqual(named);
  });

  test.each([
    'getField("price" + i).value',
    'getField("price." + i).value + getField("qty").value',
    'getField(names[i]).value',
    'getField("pri\\u0063e").value',
    'AFSimple_Calculate("SUM", new Array("price", more))',
    'AFSimple_Calculate("SUM", ["price"].concat(more))',
    'AFSimple_Calculate("SUM", "price, qty")',
    'for (var i = 0; i < this.numFields; i++) sum(this.getNthFieldName(i));',
    'event.target.name == "price"',
    'this.resetForm();',
    'eval(code)',
  ])('are not known in %s', (script) => {
    expect(fieldsNamedIn(script)).toBeUndefined();
  });

  test('are all that gets another name, and the formula in front goes', () => {
    const other = (script: string) => renameFields(script, (written) => `${written}_2`);
    expect(other(formula)).toBe(' event.value=AFMakeNumber(getField("price_2").value)*AFMakeNumber(getField("qty_2").value)');
    expect(other('AFSimple_Calculate("SUM", new Array ("SUM", \'a b\')); app.alert("SUM");')).toBe('AFSimple_Calculate("SUM", new Array ("SUM_2", \'a b_2\')); app.alert("SUM");');
  });
});

test('a script is known to use what another one has made, unless it makes that itself', () => {
  const made = new Set(madeIn('var rate = 0.2, limit;\nfunction addUp(a) { sum = 0; /* old = 1; */ a.value = sum; if (b == 1) return "c = 1"; }\nthis.fee = 5; limit = 3;'));
  expect([...made].sort()).toEqual(['addUp', 'fee', 'limit', 'rate', 'sum']);
  for (const script of ['event.value = addUp(1);', 'this.addUp(1)', 'event.value *= rate', 'event.value = fee; var fee = 1;']) expect(usesAnyOf(script, made), script).toBe(true);
  for (const script of ['var sum = 1; event.value = sum;', 'sum = 1; event.value = sum;', 'event.rate + "addUp"', '// addUp()\nevent.value = 1;']) expect(usesAnyOf(script, made), script).toBe(false);
});

test('a script that is long or odd does not hold anything up', () => {
  for (const script of [`var data = "${'A1'.repeat(500_000)}";`, 'a'.repeat(1_000_000), 'getField("'.repeat(100_000), '/* '.repeat(300_000), '"'.repeat(300_001), `AFSimple_Calculate("SUM", [${'"a", '.repeat(200_000)}`, '/** BVCALC '.repeat(50_000)]) {
    const start = performance.now();
    fieldsNamedIn(script);
    usesAnyOf(script, new Set(madeIn(script)));
    expect(performance.now() - start, script.slice(0, 20)).toBeLessThan(2000);
  }
});
