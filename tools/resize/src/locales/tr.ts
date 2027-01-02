import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Görselleri buraya bırakın',
  choose: 'Görsel seç',
  local: 'Görseller tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  format: 'Biçim',
  maxBytes: 'Dosya boyutu en fazla',
  maxSide: 'Uzun kenar en fazla',
  pixels: 'px',
  unreadable: (example: string) => `Bu boyut okunamadı. Şöyle yazın: ${example}.`,
  add: 'Görsel ekle',
  working: 'İşleniyor…',
  failures: {
    open: 'Bu tarayıcı bu görseli açamıyor.',
    tooLarge: 'Bu görsel bu tarayıcı için çok büyük. Uzun kenar için daha küçük bir sınır girin.',
  },
  capped: 'Bu tarayıcıda bu kadar büyük bir görsel için yer yok, bu yüzden görsel küçültüldü.',
  clean: 'Kameranın kaydettiği bilgiler, örneğin fotoğrafın nerede çekildiği, yeni dosyalarda yer almaz.',
};

export default texts;
