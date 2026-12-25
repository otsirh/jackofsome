import type { Localized } from '@jackofsome/kit';

interface Texts {
  offline: string;
  updated: string;
  failed: string;
  crashed: string;
  again: string;
  reload: string;
  language: string;
}

/**
 * What the site can say when nothing more can be fetched. Every visitor downloads this in every language, with the
 * first file, so whatever can wait for its own language belongs in `locales`.
 */
export const builtIn: Localized<Texts> = {
  bg: {
    offline: 'Няма връзка. Ще опитаме пак веднага щом се върне.',
    updated: 'Сайтът има нова версия. Презареди страницата, за да я отвориш.',
    failed: 'Част от сайта не се зареди. Провери връзката и опитай пак.',
    crashed: 'Нещо се счупи. Презареди страницата и опитай пак.',
    again: 'Опитай пак',
    reload: 'Презареди страницата',
    language: 'Език',
  },
  en: {
    offline: 'There is no connection. We will try again as soon as it is back.',
    updated: 'There is a new version of the site. Reload the page to open it.',
    failed: 'Part of the site did not load. Check the connection and try again.',
    crashed: 'Something broke. Reload the page and try again.',
    again: 'Try again',
    reload: 'Reload the page',
    language: 'Language',
  },
  de: {
    offline: 'Keine Verbindung. Sobald sie wieder da ist, versuchen wir es noch einmal.',
    updated: 'Es gibt eine neue Version der Website. Lade die Seite neu, um sie zu öffnen.',
    failed: 'Ein Teil der Website wurde nicht geladen. Prüfe die Verbindung und versuche es noch einmal.',
    crashed: 'Etwas ist schiefgelaufen. Lade die Seite neu und versuche es noch einmal.',
    again: 'Erneut versuchen',
    reload: 'Seite neu laden',
    language: 'Sprache',
  },
  es: {
    offline: 'No hay conexión. Lo intentaremos de nuevo en cuanto vuelva.',
    updated: 'Hay una nueva versión del sitio. Recarga la página para abrirla.',
    failed: 'Una parte del sitio no se ha cargado. Comprueba la conexión e inténtalo de nuevo.',
    crashed: 'Algo falló. Recarga la página e inténtalo de nuevo.',
    again: 'Intentar de nuevo',
    reload: 'Recargar la página',
    language: 'Idioma',
  },
  fr: {
    offline: 'Pas de connexion. Nous réessaierons dès qu’elle sera rétablie.',
    updated: 'Il y a une nouvelle version du site. Rechargez la page pour l’ouvrir.',
    failed: 'Une partie du site ne s’est pas chargée. Vérifiez la connexion et réessayez.',
    crashed: 'Un problème est survenu. Rechargez la page et réessayez.',
    again: 'Réessayer',
    reload: 'Recharger la page',
    language: 'Langue',
  },
  it: {
    offline: 'Nessuna connessione. Riproveremo appena torna.',
    updated: 'C’è una nuova versione del sito. Ricarica la pagina per aprirla.',
    failed: 'Una parte del sito non si è caricata. Controlla la connessione e riprova.',
    crashed: 'Qualcosa è andato storto. Ricarica la pagina e riprova.',
    again: 'Riprova',
    reload: 'Ricarica la pagina',
    language: 'Lingua',
  },
  pl: {
    offline: 'Brak połączenia. Spróbujemy ponownie, gdy tylko wróci.',
    updated: 'Pojawiła się nowa wersja serwisu. Odśwież stronę, aby ją otworzyć.',
    failed: 'Część serwisu się nie wczytała. Sprawdź połączenie i spróbuj ponownie.',
    crashed: 'Coś się popsuło. Odśwież stronę i spróbuj ponownie.',
    again: 'Spróbuj ponownie',
    reload: 'Odśwież stronę',
    language: 'Język',
  },
  pt: {
    offline: 'Sem conexão. Tentaremos de novo assim que ela voltar.',
    updated: 'Há uma nova versão do site. Recarregue a página para abri-la.',
    failed: 'Uma parte do site não carregou. Verifique a conexão e tente de novo.',
    crashed: 'Algo deu errado. Recarregue a página e tente de novo.',
    again: 'Tentar de novo',
    reload: 'Recarregar a página',
    language: 'Idioma',
  },
  ro: {
    offline: 'Nu există conexiune. Vom încerca din nou imediat ce revine.',
    updated: 'Există o versiune nouă a site-ului. Reîncarcă pagina ca să o deschizi.',
    failed: 'O parte a site-ului nu s-a încărcat. Verifică conexiunea și încearcă din nou.',
    crashed: 'Ceva s-a stricat. Reîncarcă pagina și încearcă din nou.',
    again: 'Încearcă din nou',
    reload: 'Reîncarcă pagina',
    language: 'Limbă',
  },
  tr: {
    offline: 'Bağlantı yok. Geri gelir gelmez yeniden deneyeceğiz.',
    updated: 'Sitenin yeni bir sürümü var. Açmak için sayfayı yenileyin.',
    failed: 'Sitenin bir bölümü yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
    crashed: 'Bir şeyler ters gitti. Sayfayı yenileyip tekrar deneyin.',
    again: 'Tekrar dene',
    reload: 'Sayfayı yenile',
    language: 'Dil',
  },
  el: {
    offline: 'Δεν υπάρχει σύνδεση. Θα δοκιμάσουμε ξανά μόλις επανέλθει.',
    updated: 'Υπάρχει νέα έκδοση του ιστότοπου. Φόρτωσε ξανά τη σελίδα για να την ανοίξεις.',
    failed: 'Ένα μέρος του ιστότοπου δεν φορτώθηκε. Έλεγξε τη σύνδεση και δοκίμασε πάλι.',
    crashed: 'Κάτι χάλασε. Φόρτωσε ξανά τη σελίδα και δοκίμασε πάλι.',
    again: 'Δοκίμασε ξανά',
    reload: 'Φόρτωσε ξανά τη σελίδα',
    language: 'Γλώσσα',
  },
  ru: {
    offline: 'Нет соединения. Попробуем снова, как только оно появится.',
    updated: 'Вышла новая версия сайта. Обновите страницу, чтобы открыть её.',
    failed: 'Часть сайта не загрузилась. Проверьте соединение и попробуйте снова.',
    crashed: 'Что-то сломалось. Обновите страницу и попробуйте снова.',
    again: 'Попробовать ещё раз',
    reload: 'Обновить страницу',
    language: 'Язык',
  },
  uk: {
    offline: 'Немає з’єднання. Спробуємо ще раз, щойно воно з’явиться.',
    updated: 'Вийшла нова версія сайту. Оновіть сторінку, щоб відкрити її.',
    failed: 'Частина сайту не завантажилася. Перевірте з’єднання та спробуйте ще раз.',
    crashed: 'Щось зламалося. Оновіть сторінку та спробуйте ще раз.',
    again: 'Спробувати ще раз',
    reload: 'Оновити сторінку',
    language: 'Мова',
  },
  ar: {
    offline: 'لا يوجد اتصال. سنحاول مجددًا فور عودته.',
    updated: 'يوجد إصدار جديد من الموقع. يُرجى إعادة تحميل الصفحة لفتحه.',
    failed: 'لم يتم تحميل جزء من الموقع. يُرجى التحقق من الاتصال والمحاولة مجددًا.',
    crashed: 'حدث خلل. يُرجى إعادة تحميل الصفحة والمحاولة مجددًا.',
    again: 'حاول مجددًا',
    reload: 'إعادة تحميل الصفحة',
    language: 'اللغة',
  },
  hi: {
    offline: 'कनेक्शन नहीं है। वापस आते ही हम फिर से कोशिश करेंगे।',
    updated: 'साइट का नया वर्शन आ गया है। उसे खोलने के लिए पेज रीलोड करें।',
    failed: 'साइट का एक हिस्सा लोड नहीं हुआ। कनेक्शन जाँचें और फिर से कोशिश करें।',
    crashed: 'कुछ गड़बड़ हो गई। पेज रीलोड करें और फिर से कोशिश करें।',
    again: 'फिर से कोशिश करें',
    reload: 'पेज रीलोड करें',
    language: 'भाषा',
  },
  zh: {
    offline: '没有网络连接。恢复后会自动重试。',
    updated: '网站已有新版本。请重新加载页面以打开新版本。',
    failed: '网站有一部分未能加载。请检查网络连接后再试。',
    crashed: '出了点问题。请重新加载页面后再试。',
    again: '重试',
    reload: '重新加载页面',
    language: '语言',
  },
  ja: {
    offline: '接続できません。つながり次第、もう一度試します。',
    updated: 'サイトの新しいバージョンがあります。ページを再読み込みして開いてください。',
    failed: 'サイトの一部を読み込めませんでした。接続を確認して、もう一度お試しください。',
    crashed: '問題が発生しました。ページを再読み込みして、もう一度お試しください。',
    again: 'もう一度試す',
    reload: 'ページを再読み込み',
    language: '言語',
  },
  ko: {
    offline: '연결되어 있지 않아요. 연결되는 대로 다시 시도할게요.',
    updated: '사이트의 새 버전이 나왔어요. 페이지를 새로고침하면 열 수 있어요.',
    failed: '사이트의 일부를 불러오지 못했어요. 연결을 확인한 다음 다시 시도해 주세요.',
    crashed: '문제가 생겼어요. 페이지를 새로고침한 다음 다시 시도해 주세요.',
    again: '다시 시도',
    reload: '페이지 새로고침',
    language: '언어',
  },
};
