import type { Texts } from './en.ts';

const move = 'Use as setas do teclado para mover, com Shift em passos maiores.';
const leave = 'Delete exclui, e Esc leva de volta às ferramentas.';

const texts: Texts = {
  dropTitle: 'Cole uma captura de tela com ⌘V ou Ctrl+V, ou solte uma imagem aqui',
  choose: 'Escolher imagem',
  paste: 'Colar',
  local: 'A imagem fica no seu navegador. Ela nunca é enviada.',
  openFailed: 'Este navegador não consegue abrir essa imagem. Tente PNG ou JPG.',
  nothingToPaste: 'Não há imagem copiada, ou o navegador não dá acesso a ela. Tente ⌘V ou Ctrl+V.',
  tools: {
    select: 'Selecionar', arrow: 'Seta', box: 'Caixa', ellipse: 'Círculo', marker: 'Marca-texto',
    pen: 'Caneta', text: 'Texto', step: 'Número', hide: 'Ocultar', crop: 'Cortar',
  },
  hints: {
    select: 'Clique em algo para mover ou alterar.',
    arrow: 'Arraste em direção ao que você quer apontar.',
    box: 'Arraste em volta de uma parte da imagem.',
    ellipse: 'Arraste em volta de uma parte da imagem.',
    marker: 'Arraste sobre o que você quer destacar.',
    pen: 'Desenhe à vontade.',
    text: 'Clique onde você quer escrever.',
    step: 'Clique para colocar o próximo número.',
    hide: 'Arraste sobre o que não pode aparecer. O trecho é totalmente coberto e não pode ser recuperado da imagem final.',
    crop: 'Arraste em volta da parte que vai ficar.',
  },
  twoFingers: 'Com dois dedos você move a imagem.',

  opposite: {
    click: 'Agora clique no canto oposto. Esc cancela.',
    tap: 'Agora toque no canto oposto.',
  },
  target: {
    click: 'Agora clique no que a seta deve apontar. Esc cancela.',
    tap: 'Agora toque no que a seta deve apontar.',
  },

  keys: {
    put: 'Sem mouse, pressione Enter e o item aparece no centro.',
    crop: 'Sem mouse, pressione Enter e uma moldura aparece no centro.',
    select: 'Sem mouse, chegue até o item com a tecla Tab.',
    pen: 'Para desenhar, é preciso um mouse, um dedo ou uma caneta.',
    typing: 'Pressione Esc quando terminar.',
    arrow: `${move} Com Tab você chega às duas extremidades. ${leave}`,
    area: `${move} Com Tab você chega aos cantos. ${leave}`,
    text: `Enter abre o texto. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Com Tab você chega aos cantos. Enter corta a imagem, e Esc deixa como está.`,
    handle: move,
  },
  names: { marker: 'Destaque', pen: 'Traço de caneta', step: (n: number) => `Número ${n}`, hide: 'Parte oculta', frame: 'Parte que vai ficar' },
  ends: ['Início', 'Ponta'],
  corners: ['Canto superior esquerdo', 'Canto superior direito', 'Canto inferior direito', 'Canto inferior esquerdo'],
  removed: 'Excluído.',
  cropped: 'A imagem foi cortada.',
  colors: { red: 'Vermelho', yellow: 'Amarelo', green: 'Verde', blue: 'Azul', black: 'Preto', white: 'Branco' },
  sizes: ['Fino', 'Médio', 'Grosso'],
  undo: 'Desfazer',
  redo: 'Refazer',
  remove: 'Excluir',
  uncrop: 'Restaurar a imagem inteira',
  other: 'Outra imagem',
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'O navegador não permitiu copiar. Baixe a imagem.',
  download: 'Baixar',
  downloadFailed: 'Não foi possível salvar a imagem. Suas alterações continuam aqui. Tente cortar uma parte menor.',
  tooLarge: 'Esta imagem é grande demais para este navegador. Suas alterações continuam aqui. Tente cortar uma parte menor.',
  capped: 'Este navegador não tem espaço para uma imagem tão grande, por isso ela saiu menor.',
  tooLong: 'O texto é longo demais para a imagem, e o final vai faltar. Encurte-o.',
  unsaved: 'Há alterações que não foram copiadas nem baixadas. Descartar?',
  canvas: 'Imagem com anotações',
};

export default texts;
