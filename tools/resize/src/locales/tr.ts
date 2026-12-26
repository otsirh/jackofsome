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
  download: 'İndir',
  downloadAll: 'Tümünü indir',
  packing: 'Hazırlanıyor…',
  remove: 'Kaldır',
  waiting: 'Bekliyor…',
  working: 'İşleniyor…',
  failures: {
    open: 'Bu tarayıcı bu görseli açamıyor.',
    tooLarge: 'Bu görsel bu tarayıcı için çok büyük. Uzun kenar için daha küçük bir sınır girin.',
    packing: 'Dosyalar bir araya getirilemedi. Tek tek indirin.',
  },
  before: 'Bu, önceki ayarlarla yapıldı.',
  capped: 'Bu tarayıcıda bu kadar büyük bir görsel için yer yok, bu yüzden görsel küçültüldü.',
  still: 'Animasyon sabit bir görsele dönüşür.',
  clean: 'Yeni dosyalar kameradan hiçbir bilgi taşımaz; örneğin fotoğrafın nerede çekildiğini.',
};

export default texts;
