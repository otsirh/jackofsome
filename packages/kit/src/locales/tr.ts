import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Kopyala',
  copied: 'Kopyalandı',
  copyFailed: 'Olmadı',
  undone: 'Geri alındı.',
  redone: 'Yinelendi.',
  openFile: 'Dosya aç',
  opening: 'Açılıyor…',
  clear: 'Temizle',
  earlier: 'Önceki metniniz kaybolmadı.',
  bringBack: 'Geri getir',
  onlyPart: (file: string) => `Bu metin burada düzenlenemeyecek kadar büyük${file && ` (${file})`}. Kutu metnin yalnızca bir bölümünü gösterir, ama sayfadaki diğer her şey metnin tamamını kullanır.`,
  show: 'Göster',
  close: 'Kapat',
  notText: 'Bu bir metin dosyası değil.',
  notOpened: 'Bu tarayıcı dosyayı açamadı. Sayfayı yenileyip tekrar deneyin. Bu da işe yaramazsa tarayıcıyı güncelleyin veya başka bir tarayıcı kullanın.',
  saveFirst: 'Üzerinde çalıştığınız bir şey varsa yenilemeden önce kaydedin.',
  outdated: 'Dosya son değişiklikleriniz olmadan oluşturuldu. Yeniden indirin.',
  onlyTaken: (names: string, count: number) =>
    `Burada aynı anda yalnızca ${count > 1 ? 'iki' : 'bir'} dosya açılabilir. ${names} dışındakiler alınmadı.`,
  others: (count: number) => `${count} dosya daha`,
  fileFailures: {
    folder: 'Bu bir klasör. Klasörü açıp ihtiyacınız olan dosyayı bırakın.',
    noRoom: 'Bu dosya bu tarayıcı için çok büyük. Başka bir tarayıcı ya da daha küçük bir dosya deneyin.',
    nothing: 'Bu klasörde burada açılabilecek bir şey yok.',
    tooMany: 'Bu klasörde ve alt klasörlerinde çok fazla dosya var. Daha küçük bir klasör ya da yalnızca ihtiyacınız olan dosyaları bırakın.',
    unreadable: 'Dosya okunamadı. Seçildikten sonra taşınmış, silinmiş veya değiştirilmiş olabilir. Dosyayı yeniden seçin.',
  },
  late: (count: number) => (count > 1
    ? 'Dosyalar henüz gelmedi. Hâlâ buluttan veya başka bir bilgisayardan indiriliyor olabilirler. Gelir gelmez onlarla devam edeceğiz.'
    : 'Dosya henüz gelmedi. Hâlâ buluttan veya başka bir bilgisayardan indiriliyor olabilir. Gelir gelmez onunla devam edeceğiz.'),
  fileList: {
    download: 'İndir',
    downloadAll: 'Tümünü indir',
    share: 'Paylaş',
    // The mark says where this word may be parted: it can be wider than the button that it is on.
    packing: 'Hazır\u00adlanıyor…',
    packingFailed: 'Dosyalar bir araya getirilemedi. Tek tek indirin.',
    remove: 'Kaldır',
    waiting: 'Bekliyor…',
    before: 'Bu, önceki ayarlarla yapıldı.',
    now: 'şimdi',
    becomes: (before, after) => `${before}, şimdi ${after}`,
  },
  characters: {
    tab: 'sekme',
    noBreak: (code: string) => `bölünmez boşluk (${code})`,
    space: (code: string) => `özel boşluk (${code})`,
    unseen: (code: string) => `görünmez karakter (${code})`,
    other: (code: string) => `özel karakter (${code})`,
    wide: 'geniş biçim',
    narrow: 'dar biçim',
  },
};

export default texts;
