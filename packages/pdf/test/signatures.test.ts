import { PDFDict, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf } from '../../e2e/src/samples/rawPdf.ts';
import { isSigned } from '../src/signatures.ts';
import { load, save } from '../src/write.ts';

/** A signature, as far as anybody asks here. No reader would find it to be right. */
const signature = (more = '') => `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <53> ${more} >>`;
const [AUTHOR, RIGHTS] = [signature('/Name (Author)'), signature('/Name (Rights) /Reference [<< /Type /SigRef /TransformMethod /UR3 >>]')];

/** A document with these entries in its catalog, and with these objects. The signature of the author is object 8, the one for the rights object 9. */
const file = (catalog: string, objects: Record<number, string> = {}) =>
  rawPdf('form.pdf', { ...rawPages(['Form']), 1: `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, 8: AUTHOR, 9: RIGHTS, ...objects }).bytes;

/** What an entry of the catalog says in the file that is written, and whether the two signatures are in there. */
async function written(bytes: Uint8Array, key: string) {
  const saved = await save(await load(bytes, null), { useObjectStreams: false });
  const { catalog } = await load(saved, null);
  const text = Buffer.from(saved).toString('latin1');
  return { entry: catalog.lookup(PDFName.of(key)) as PDFObject | undefined, author: text.includes('(Author)'), rights: text.includes('(Rights)') };
}

describe('the rights that an author has given to whoever opens the file in Adobe Reader', () => {
  test.each<[string, string, Record<number, string>?]>([
    ['alone', '/Perms << /UR3 9 0 R >>'],
    ['in the old way', '/Perms << /UR 9 0 R >>'],
    ['in both ways', '/Perms << /UR 9 0 R /UR3 9 0 R >>'],
    ['in an object of its own', '/Perms 10 0 R', { 10: '<< /UR3 9 0 R >>' }],
    ['all in the catalog itself', `/Perms << /UR3 ${RIGHTS} >>`],
    ['but the signature is missing', '/Perms << /UR3 99 0 R >>'],
    ['but all of it is missing', '/Perms 99 0 R'],
    ['but as a list', '/Perms [9 0 R]'],
    ['but so that nobody can read them', '/Perms 10 0 R', { 10: '<< /UR3 9 0 R /P (  >>' }],
  ])('are not in a file that is written anew: %s', async (_, catalog, objects) => {
    expect(await written(file(catalog, objects), 'Perms')).toEqual({ entry: undefined, author: false, rights: false });
  });

  test('go, and what the author has signed stays', async () => {
    for (const rights of ['', '/UR3 9 0 R']) {
      const { entry, ...others } = await written(file(`/Perms << /DocMDP 8 0 R ${rights} >>`), 'Perms');
      expect((entry as PDFDict).keys().map(String)).toEqual(['/DocMDP']);
      expect(others).toEqual({ author: true, rights: false });
    }
  });
});

test.each([[3, 1], [2, 0], [1, 1]])('nobody is asked whether to give up signatures that do not hold any more (flags %i)', async (flags, left) => {
  const { entry } = await written(file(`/AcroForm << /Fields [] /SigFlags ${flags} >>`), 'AcroForm');
  expect(String((entry as PDFDict).get(PDFName.of('SigFlags')))).toBe(String(left));
});

describe('a file', () => {
  const form = (fields: string, more = '') => `/AcroForm << /Fields [${fields}] ${more} >>`;
  const place = '/Type /Annot /Subtype /Widget /Rect [60 60 200 100] /P 4 0 R';

  test.each([
    ['in a field', form('10 0 R', '/SigFlags 3'), { 10: `<< /FT /Sig /T (Author) /V 8 0 R ${place} >>` }],
    ['and nobody sees it', form('10 0 R', '/SigFlags 3'), { 10: '<< /FT /Sig /T (Author) /V 8 0 R >>' }],
    ['and the form does not say so', form('10 0 R'), { 10: `<< /FT /Sig /T (Author) /V 8 0 R ${place} >>` }],
    ['in a field that is a part of another one', form('10 0 R'), { 10: '<< /FT /Sig /T (Signatures) /Kids [11 0 R] >>', 11: `<< /T (Author) /Parent 10 0 R /V 8 0 R ${place} >>` }],
    ['and it is all in the form itself', form(`<< /FT /Sig /T (Author) /V ${AUTHOR} >>`), {}],
    ['only by the author, in no field', '/Perms << /DocMDP 8 0 R >>', {}],
  ])('is signed %s', async (_, catalog, objects) => {
    expect(isSigned(await load(file(catalog, objects), null))).toBe(true);
  });

  test.each([
    ['with no form', '', {}],
    ['with a place where somebody is to sign', form('10 0 R', '/SigFlags 1'), { 10: `<< /FT /Sig /T (Author) ${place} >>` }],
    ['with a place that is only prepared for it', form('10 0 R', '/SigFlags 1'), { 10: `<< /FT /Sig /T (Author) /V << /Type /Sig /Filter /Adobe.PPKLite >> ${place} >>` }],
    ['with fields that lead in a circle', form('10 0 R'), { 10: '<< /FT /Tx /T (Name) /V (Maria) /Kids [11 0 R] >>', 11: '<< /Parent 10 0 R /Kids [10 0 R] >>' }],
    ['with rights for Adobe Reader', '/Perms << /UR3 9 0 R >>', {}],
    ['whose signature is missing', `/Perms << /DocMDP 99 0 R >> ${form('10 0 R')}`, { 10: `<< /FT /Sig /T (Author) /V 99 0 R ${place} >>` }],
  ])('is not signed %s', async (_, catalog, objects) => {
    expect(isSigned(await load(file(catalog, objects), null))).toBe(false);
  });
});
