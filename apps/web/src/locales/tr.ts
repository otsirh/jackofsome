import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Dosyayı bırakın, işiniz bitsin',
  lead: 'Kurulum yok, hesap yok, ödeme yok. Dosyalar tarayıcınızda işlenir ve hiçbir yere yüklenmez.',
  drop: 'Dosyaları buraya bırakın',
  choose: 'Dosya seç',
  word: 'Word dosyaları henüz burada açılamıyor. Dosyayı Word, Pages veya Google Dokümanlar’da açın, PDF olarak kaydedip tekrar bırakın.',
  office: 'Bu dosya türü için henüz bir araç yok. Dosyayı oluşturulduğu programda açın, PDF olarak kaydedip tekrar bırakın.',
  image: 'Bu görsel türü için henüz bir araç yok. Görseli başka bir programda açın; PDF, JPG veya PNG olarak kaydedip tekrar bırakın.',
  unsupported: 'Bu dosya türü için henüz bir araç yok.',
  unsupportedTogether: 'Hiçbir araç bu dosyaları birlikte açamıyor. Tek tek deneyin.',
  which: (name: string, count: number) => (count > 1 ? `Bu ${count} dosyayla ne yapalım?` : `“${name}” dosyasıyla ne yapalım?`),
  onlyTaken: (names: string, count: number) =>
    `Burada aynı anda yalnızca ${count > 1 ? 'iki' : 'bir'} dosya açılabilir. ${names} dışındakiler alınmadı.`,
  leftOut: (names: string, count: number) => `${names} alınmadı, çünkü bu araç ${count > 1 ? 'bunları' : 'bu dosyayı'} açamıyor.`,
  others: (count: number) => `${count} dosya daha`,
  tools: 'Araçlar',
  loading: 'Yükleniyor…',
  notFound: 'Böyle bir sayfa yok.',
  home: 'Başa dön',
  notYet: 'Dil henüz değişmedi.',
  saveFirst: 'Üzerinde çalıştığınız bir şey varsa yenilemeden önce kaydedin.',
  licenses: 'Açık kaynak lisansları',
};

export default texts;
