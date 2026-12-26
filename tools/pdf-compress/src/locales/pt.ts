import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Solte um PDF aqui',
  choose: 'Escolher PDF',
  local: 'O arquivo fica no seu navegador. Ele nunca é enviado.',
  opening: 'Abrindo…',
  failures: {
    word: 'Este é um arquivo do Word. Salve como PDF e adicione de novo.',
    xfa: 'Só o Adobe Reader abre este formulário. Imprima-o em PDF por lá e adicione o novo arquivo.',
    'no-pages': 'Nenhuma página foi encontrada neste PDF. Crie-o de novo ou peça outro a quem o enviou.',
    invalid: 'Não dá para abrir como PDF. Pode estar danificado ou ser outro tipo de arquivo. Se ele abrir em outro programa, imprima-o em PDF por lá e adicione o novo arquivo.',
  },
  limit: 'Arquivo de até',
  unreadable: (example: string) => `Não deu para entender este tamanho. Digite assim: ${example}.`,
  other: 'Outro arquivo',
  download: 'Baixar',
  pages: (count: number) => (count === 1 ? '1 página' : `${count} páginas`),
  askLimit: 'Digite o tamanho máximo que o arquivo pode ter.',
  already: 'O arquivo já é pequeno o bastante.',
  working: 'Processando…',
  progress: (attempt: number, picture: number, pictures: number) => `Tentativa ${attempt}: imagem ${picture} de ${pictures}`,
  recoded: (count: number) => (count === 1 ? '1 imagem foi salva de novo, menor.' : `${count} imagens foram salvas de novo, menores.`),
  lossless: 'Nada se perdeu: o arquivo só foi salvo de forma mais compacta.',
  short: (limit: string) => `Não dá para chegar a ${limit}. Este é o menor tamanho possível.`,
  cannot: 'Este arquivo não pode ficar menor.',
  rest: (size: string) => `${size} do arquivo são texto, fontes, desenhos e imagens de tipos que ficam como estão.`,
  floor: 'As imagens já estão tão pequenas quanto esta ferramenta as deixa. Menores que isso, e as letras miúdas não dariam mais para ler.',
  gaveUp: 'Algumas imagens não puderam ser salvas de novo: talvez falte memória ao navegador. Tente em outro navegador ou em um computador.',
  broken: (count: number) => (count === 1 ? '1 imagem do arquivo está incompleta ou danificada, por isso ficou como estava.' : `${count} imagens do arquivo estão incompletas ou danificadas, por isso ficaram como estavam.`),
  failed: 'Não deu para reduzir o arquivo. Se ele abrir em outro programa, imprima-o em PDF por lá e adicione o novo arquivo, ou use outro navegador.',
  privateCopy: 'O programa que criou este arquivo guarda nele também uma cópia própria para edição. O novo arquivo não leva essa cópia. As páginas têm a mesma aparência, mas guarde o original para mudanças futuras.',
  digitallySigned: 'Este arquivo tem assinatura digital. Ela continua visível no novo arquivo, mas deixa de ser válida.',
  unlocked: 'O arquivo baixado não terá senha. Cuidado para quem você envia.',
  kept: 'O texto continua sendo texto: ainda dá para pesquisar e copiar. Só as imagens do arquivo são salvas de novo, com menos pixels e um pouco menos de detalhe.',
};

export default texts;
