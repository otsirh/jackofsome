const PATHS = {
  select: 'M5 3l14 8-6.5 1.8L9 19Z',
  arrow: 'M5 19L19 5M10 5h9v9',
  box: 'M4 6h16v12H4Z',
  ellipse: 'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7Z',
  marker: 'M9 14l-3 3v3h4l2-2M9 14l8-10 4 4-9 9ZM3 21h18',
  pen: 'M3 17c3-8 6-11 8-9s-4 8-1 9 5-7 7-6-1 5 4 5',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  step: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM10 9l2.5-1.5V16',
  hide: 'M3 3l18 18M10 5.3A10 10 0 0 1 21 12a14 14 0 0 1-2.5 3.3M6 7a14 14 0 0 0-3 5c2 4 5 6.5 9 6.5a9 9 0 0 0 4-1',
  crop: 'M7 2v15h15M2 7h15v15',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  copy: 'M9 9h11v11H9ZM15 9V4H4v11h5',
  check: 'M5 12l5 5L19 7',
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
