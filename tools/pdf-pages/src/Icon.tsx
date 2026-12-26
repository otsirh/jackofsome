const PATHS = {
  add: 'M12 5v14M5 12h14',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  rotate: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  earlier: 'M15 5l-7 7 7 7',
  later: 'M9 5l7 7-7 7',
  check: 'M5 12l5 5L19 7',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      viewBox="0 0 24 24" style={{ width: '1.125rem', height: '1.125rem' }} aria-hidden="true" data-icon={name}
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
