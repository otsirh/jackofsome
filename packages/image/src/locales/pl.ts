import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Plik jest niekompletny: brakuje części obrazu. Pobierz go lub skopiuj jeszcze raz.',
  mistake: 'W tym rysunku jest błąd, dlatego przeglądarki nie mogą go pokazać. Otwórz go w programie, w którym powstał, i zapisz ponownie.',
  endless: 'Ten rysunek powtarza swoje części tyle razy, że przeglądarka nigdy by go nie ukończyła. Zapisz go jako PNG w programie, w którym powstał.',
  blank: 'Na tym rysunku nic nie widać.',
  lacksPictures: 'Niektóre obrazy z tego rysunku są w innych plikach, a tych tu nie ma. Osadź je w programie, w którym powstał, i zapisz go ponownie.',
  lacksFonts: (names: string, count: number) =>
    `Ta przeglądarka nie ma ${count > 1 ? 'czcionek' : 'czcionki'} ${names}, dlatego tekst na tym rysunku wygląda inaczej. Zamień tekst na krzywe w programie, w którym powstał rysunek, i zapisz go ponownie.`,
  animated: 'Animacja staje się nieruchomym obrazem.',
  refused: 'Ta przeglądarka nie pozwala witrynie odczytać tego, co narysowała. Obraz byłby nieprawidłowy, więc go nie utworzono.',
  allow: 'Zezwól tej witrynie na używanie danych obrazu canvas i spróbuj ponownie. Jeśli przeglądarka sama nie zapyta, kliknij małą ikonę obrazka na początku paska adresu.',
  still: 'Nadal brak zgody. Jeśli przeglądarka ani nie pyta, ani nie pokazuje takiej ikony, użyj innej przeglądarki.',
  again: 'Spróbuj ponownie',
};

export default texts;
