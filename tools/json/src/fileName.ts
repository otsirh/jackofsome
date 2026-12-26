import { newFileName } from '@jackofsome/kit';

/**
 * What the file is called that is handed over. One that was opened keeps its name, in whatever form it is given back: the
 * data in it is the same, and the program that it is for looks for that name. A text that was typed has none.
 */
export function fileName(from?: File): string {
  if (!from) return 'data.json';
  // Where JSON is not let through, it is sent as `report.json.txt`.
  const name = from.name.replace(/(\.json)\.[^.]*$/i, '$1');
  return newFileName(name, /\.json$/i.exec(name)?.[0] ?? '.json');
}
