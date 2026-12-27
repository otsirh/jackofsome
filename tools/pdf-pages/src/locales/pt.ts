import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Solte arquivos PDF e fotos aqui',
  choose: 'Escolher arquivos',
  local: 'Os arquivos ficam no seu navegador. Eles nunca são enviados.',
  opening: 'Abrindo…',
  goOnWithout: (count: number) => (count > 1 ? 'Continuar sem eles' : 'Continuar sem ele'),
  failures: {
    word: 'Este é um arquivo do Word. Salve como PDF e adicione de novo.',
    xfa: 'Só o Adobe Reader abre este formulário. Imprima-o em PDF por lá e adicione o novo arquivo.',
    'no-pages': 'Nenhuma página foi encontrada neste PDF. Crie-o de novo ou peça outro a quem o enviou.',
    invalid: 'Não dá para abrir como PDF. Pode estar danificado ou ser outro tipo de arquivo. Se ele abrir em outro programa, imprima-o em PDF por lá e adicione o novo arquivo.',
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
  digitallySigned: 'Um dos arquivos tem assinatura digital. No novo arquivo ela não é mais válida, mesmo que ainda apareça.',
  unlocked: 'O arquivo baixado não terá senha. Cuidado para quem você envia.',
  attached: (names: string, count: number) => (count === 1
    ? `Há um arquivo anexado que não aparece em nenhuma página: ${names}. Ele só entra no novo arquivo se você o incluir, porque pode revelar o que havia em uma página excluída.`
    : `Há arquivos anexados que não aparecem em nenhuma página: ${names}. Eles só entram no novo arquivo se você os incluir, porque podem revelar o que havia em uma página excluída.`),
  include: 'Incluir no novo arquivo',
  saveFailed: 'Não foi possível salvar o arquivo. Suas páginas continuam aqui.',
  sourceFailed: (name: string) => `Não foi possível incluir ${name}. Remova as páginas dele e tente de novo.`,
  stillThere: (pages: string) => `A página ${pages} ainda contém parte de uma página excluída. Ela não aparece, mas quem receber o arquivo pode tirá-la de lá.`,
  asPicture: 'Salva como imagem, a página fica com a mesma aparência e não contém mais nada. Mas o texto dela não poderá mais ser selecionado e os links deixarão de funcionar.',
  savePicture: 'Salvar como imagem',
  downloadAnyway: 'Baixar como está',
  unsaved: 'Suas páginas não foram baixadas. Descartar?',
};

export default texts;
