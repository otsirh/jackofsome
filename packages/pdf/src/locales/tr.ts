import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Bu dosya parola korumalı',
  password: 'Parola',
  show: 'Parolayı göster',
  wrong: 'Yanlış parola. Tekrar deneyin.',
  open: 'Aç',
  cancel: 'İptal',
  otherLock: 'Bu PDF korumalı. Yalnızca belirli kişiler veya programlar açabilir ve burada hiçbir parolayla açılmaz. Sizde başka bir programda açılıyorsa ve sahibi izin veriyorsa oradan bu koruma olmadan bir kopyasını kaydedin veya PDF olarak yazdırıp yeni dosyayı burada açın.',
  notYet: 'Bu sayfa henüz tam olarak gösterilemiyor.',
  unread: 'Bu sayfadaki bir şey burada gösterilemiyor. Dosyada kalır.',
  unshown: 'Bu sayfa burada gösterilemiyor. İçeriği dosyada kalır.',
  pagesMissing: 'Bu PDF tam değil: Bazı sayfaları eksik. Yeni dosyada yalnızca kalan sayfalar olacak. Eksik sayfalara ihtiyacınız varsa PDF’yi yeniden indirin ya da gönderenden yenisini isteyin.',
  print: 'Yazdırmak için PDF’yi indirin ve o dosyayı yazdırın.',
  portfolio: 'Bu PDF bir portföy: İçindeki belgeler ekli dosyalardır ve bu araç yalnızca kapak sayfasıyla çalışır. İhtiyacınız olanları Adobe Reader ile kaydedip burada açın.',
  wrapper: 'Bu PDF yalnızca bir kapak sayfası. Asıl belge onun içinde ve korumalı: Yalnızca belirli kişiler veya programlar açabilir, bu araç açamaz. Sizde başka bir programda açılıyorsa ve sahibi izin veriyorsa oradan bu koruma olmadan bir kopyasını kaydedin veya PDF olarak yazdırıp yeni dosyayı burada açın.',
  lockedFiles: 'Bu PDF dosyasının ekleri parola korumalı. Yeni dosyada yer almayacaklar, ancak onları özgün dosyadan, örneğin Adobe Reader ile, hâlâ açabilirsiniz.',
  formStopped: (pages: string, count: number) => `${count > 1 ? `${pages} numaralı sayfalardaki` : `Sayfa ${pages} üzerindeki`} form artık her şeyi kendiliğinden yapmıyor, örneğin toplamı hesaplamıyor. Orada bir şeyi değiştirirseniz, ona bağlı olanları da elle düzeltin.`,
};

export default texts;
