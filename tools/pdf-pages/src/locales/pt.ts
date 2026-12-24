import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Solte arquivos PDF e fotos aqui',
  choose: 'Escolher arquivos',
  local: 'Os arquivos ficam no seu navegador. Eles nunca são enviados.',
  opening: 'Abrindo…',
  failures: {
    word: 'Este é um arquivo do Word. Salve como PDF e adicione de novo.',
    xfa: 'Só o Adobe Reader abre este formulário. Imprima-o em PDF por lá e adicione o novo arquivo.',
    invalid: 'Não dá para abrir como PDF. Pode estar danificado ou ser outro tipo de arquivo.',
    image: 'Este navegador não consegue abrir essa imagem. Tente JPG ou PNG.',
  },
  add: 'Adicionar arquivos',
  selectAll: 'Selecionar tudo',
  selectNone: 'Limpar seleção',
  selected: (count: number) => `Selecionadas: ${count}`,
  rotate: 'Girar',
  remove: 'Excluir',
  keep: 'Manter só as selecionadas',
  undo: 'Desfazer',
  redo: 'Refazer',
  download: 'Baixar PDF',
  saving: 'Salvando…',
  hint: 'Arraste as páginas para reordenar. No celular, toque e segure antes de arrastar.',
  empty: 'Não sobrou nenhuma página.',
  page: (number: number) => `Página ${number}`,
  from: (name: string, page: number) => `${name}, p. ${page}`,
  earlier: 'Mover para antes',
  later: 'Mover para depois',
  dragging: (count: number) => (count === 1 ? '1 página' : `${count} páginas`),
  digitallySigned: 'Um dos arquivos tem assinatura digital. Ela continua visível no novo arquivo, mas deixa de ser válida.',
  unlocked: 'O arquivo baixado não terá senha. Cuidado para quem você envia.',
  saveFailed: 'Não foi possível salvar o arquivo. Suas páginas continuam aqui.',
  sourceFailed: (name: string) => `${name} está danificado e não pode ser incluído. Remova as páginas dele e tente de novo.`,
  unsaved: 'Suas páginas não foram baixadas. Descartar?',
};

export default texts;
