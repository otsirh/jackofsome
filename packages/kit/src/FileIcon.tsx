const PATHS = {
  add: 'M12 5v14M5 12h14',
  remove: 'M6 6l12 12M18 6L6 18',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  becomes: 'M4 12h15M13 6l6 6-6 6',
  // Each system has a sign of its own for it. On Android that of an iPhone would be taken for an upload, and nothing is uploaded here.
  shareOnApple: 'M12 15V3.5M8 7.5l4-4 4 4M8 10.5H6v10h12v-10h-2',
  shareElsewhere: 'M8.5 13.5l7 4M15.5 6.5l-7 4M21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
} as const;

export function FileIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      viewBox="0 0 24 24" style={{ width: '1.125rem', height: '1.125rem' }} aria-hidden="true" data-icon={name}
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
