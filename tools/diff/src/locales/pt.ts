import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Versão antiga',
  right: 'Versão nova',
  placeholder: 'Cole um texto ou solte um arquivo aqui',
  swap: 'Inverter',
  swapped: 'Invertidos.',
  ignoreCase: 'Ignorar maiúsculas e minúsculas',
  ignoreSpaces: 'Ignorar espaços',
  split: 'Lado a lado',
  unified: 'Uma coluna',
  empty: 'Coloque texto nos dois lados para ver as diferenças.',
  identical: 'Os textos são exatamente iguais.',
  filesDiffer: 'Os textos são exatamente iguais, mas os arquivos não.',
  equivalent: 'Não há diferenças a mostrar. Os textos só diferem nos finais de linha ou no que você decidiu ignorar.',
  none: 'Não há diferenças a mostrar.',
  inPieces: (letter: string, lines: string) => `Algumas letras, como “${letter}”, estão gravadas de forma diferente nas duas versões (linhas da versão nova: ${lines}). Para quem lê, são iguais, mas um programa pode distingui-las.`,
  besides: 'Fora isso, os textos só diferem nos finais de linha ou no que você decidiu ignorar.',
  lineEnds: (lines: string) => `Os finais de linha também são diferentes (linhas da versão nova: ${lines}).`,
  mark: (isNew: boolean) => `Só a versão ${isNew ? 'nova' : 'antiga'} começa com uma marca de ordem de bytes (BOM). Ela diz aos programas como ler o arquivo e não aparece no texto. Alguns programas precisam dela, e outros dão erro por causa dela.`,
  encodings: (older: string, newer: string) => `Os arquivos têm codificações diferentes: a versão antiga foi lida como ${older}, e a nova, como ${newer}. Um programa que confunde uma com a outra mostra letras erradas.`,
  tooDifferent: 'Os textos são grandes e diferentes demais para comparar aqui. Tente com um trecho menor.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'linha alterada' : 'linhas alteradas'}`,
      added && `${added} ${added === 1 ? 'adicionada' : 'adicionadas'}`,
      removed && `${removed} ${removed === 1 ? 'removida' : 'removidas'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Mostrar mais ${count} linha inalterada` : `Mostrar mais ${count} linhas inalteradas`),
  more: (count: number) => (count === 1 ? `Mostrar mais ${count} linha` : `Mostrar mais ${count} linhas`),
  unchanged: (count: number) => (count === 1 ? `${count} linha inalterada` : `${count} linhas inalteradas`),
  missing: (count: number) => (count === 1 ? `Mais ${count} linha não foi impressa` : `Mais ${count} linhas não foram impressas`),
  kinds: { changed: 'Alterada', added: 'Adicionada', removed: 'Removida' },
};

export default texts;
