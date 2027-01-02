const PATHS = {
  select: 'M5 3l14 8-6.5 1.8L9 19Z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  check: 'M4 13l6 6L20 5',
  cross: 'M5 5l14 14M19 5L5 19',
  date: 'M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4',
  sign: 'M3 17c4-1 7-12 9-12s-3 11-1 11 3-5 4.5-5 0 4 2 4 2-1 3.5-2M3 21h18',
  edit: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24" style={{ width: '1.25rem', height: '1.25rem' }} aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
