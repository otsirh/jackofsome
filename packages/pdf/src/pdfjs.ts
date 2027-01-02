// Before pdf.js, which calls them.
import './standIns.ts';
import { loadOnce } from '@jackofsome/kit';

/**
 * pdf.js. It is three times as heavy as the rest of a PDF tool, and nobody needs it to choose a file, so it is fetched
 * apart. The first screen of a tool asks for it with `keepAsking()`, so that it is on its way while a person looks for
 * their file, and `openDocument()` waits for it.
 *
 * This is the legacy build. The default one needs a browser from the last few months and fails in any older one.
 */
export const loadPdfjs = loadOnce((_: void) => import('pdfjs-dist/legacy/build/pdf.mjs'));

/*
 * Some numbers of pdf.js, for the code that has it draw pages. That code comes together with the first screen, and would
 * bring all of pdf.js along for them. A unit test holds them against the ones in pdf.js itself.
 */

/** The steps that a page is drawn in. */
export const OPS = { dependency: 1, showText: 44, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginAnnotation: 80, endAnnotation: 81 };
/** What is drawn of the notes and fields on a page: all of them, all but the fields, or all with the values that it was told. */
export const AnnotationMode = { ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 };
