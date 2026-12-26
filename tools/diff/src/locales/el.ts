import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Παλιά έκδοση',
  right: 'Νέα έκδοση',
  placeholder: 'Επικόλλησε κείμενο ή σύρε εδώ ένα αρχείο',
  swap: 'Αντιμετάθεση',
  ignoreCase: 'Αγνόηση πεζών/κεφαλαίων',
  ignoreSpaces: 'Αγνόηση κενών',
  split: 'Δίπλα δίπλα',
  unified: 'Μία στήλη',
  empty: 'Βάλε κείμενο και στις δύο πλευρές για να δεις τις διαφορές.',
  identical: 'Τα κείμενα είναι ακριβώς ίδια.',
  equivalent: 'Καμία διαφορά για εμφάνιση. Τα κείμενα διαφέρουν μόνο στις αλλαγές γραμμής ή σε όσα επέλεξες να αγνοηθούν.',
  tooDifferent: 'Τα κείμενα είναι πολύ μεγάλα και διαφορετικά για να συγκριθούν εδώ. Δοκίμασε με μικρότερο τμήμα τους.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'γραμμή άλλαξε' : 'γραμμές άλλαξαν'}`,
      added && `${added} ${added === 1 ? 'προστέθηκε' : 'προστέθηκαν'}`,
      removed && `${removed} ${removed === 1 ? 'αφαιρέθηκε' : 'αφαιρέθηκαν'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Εμφάνιση ${count} ακόμη αμετάβλητης γραμμής` : `Εμφάνιση ${count} ακόμη αμετάβλητων γραμμών`),
  more: (count: number) => (count === 1 ? `Εμφάνιση ${count} ακόμη γραμμής` : `Εμφάνιση ${count} ακόμη γραμμών`),
  unchanged: (count: number) => (count === 1 ? `${count} αμετάβλητη γραμμή` : `${count} αμετάβλητες γραμμές`),
  missing: (count: number) => (count === 1 ? `${count} ακόμη γραμμή δεν εκτυπώθηκε` : `${count} ακόμη γραμμές δεν εκτυπώθηκαν`),
  kinds: { changed: 'Άλλαξε', added: 'Προστέθηκε', removed: 'Αφαιρέθηκε' },
};

export default texts;
