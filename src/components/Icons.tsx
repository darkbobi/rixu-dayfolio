'use client';

export type IconName =
  | 'search'
  | 'help'
  | 'arrow'
  | 'mood'
  | 'place'
  | 'weather'
  | 'brand'
  | 'grid'
  | 'palette'
  | 'spark'
  | 'calendar'
  | 'plus'
  | 'close'
  | 'layers'
  | 'stack'
  | 'clock'
  | 'hourglass'
  | 'seal'
  | 'cycle'
  | 'hand'
  | 'drive'
  | 'edit'
  | 'check'
  | 'flag'
  | 'trash'
  | 'undo'
  | 'download'
  | 'upload';

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.1a2.7 2.7 0 0 1 5.3.6c0 2-2.7 2.2-2.7 4.2M12 17h.01" />
    </>
  ),
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  mood: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.2 14.2c2.1 2.8 5.5 2.8 7.6 0M8.5 9h.1m6.8 0h.1" />
    </>
  ),
  place: (
    <>
      <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  weather: (
    <path d="M5 19a4 4 0 0 1 0-8 5 5 0 0 1 9.5 1.5A3.3 3.3 0 1 1 16 19ZM13 7a3.5 3.5 0 0 1 6 3m-3-7V1m5 4 1.5-1.5M21 10h2" />
  ),
  brand: (
    <g stroke="none" transform="scale(.5)">
      <rect width="48" height="48" rx="11" fill="#75384b" />
      <g transform="translate(13 36)" fill="#ffe8ce">
        <path d="M0 0-5-23l5-1L3-1z" opacity=".55" />
        <path d="M1-1 4-28l5 1L5-1z" opacity=".70" />
        <path d="M4-1 15-27l6 3L8 0z" opacity=".86" />
        <path d="m5-1 22-19 5 7L10 4 3 5z" />
        <circle cx="6" cy="1" r="1.8" fill="#75384b" />
      </g>
    </g>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.4" />
      <rect x="14" y="3" width="7" height="7" rx="1.4" />
      <rect x="3" y="14" width="7" height="7" rx="1.4" />
      <rect x="14" y="14" width="7" height="7" rx="1.4" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.3-3.6c-1.4-1.1-.7-3.4 1.2-3.4h2.3A3.6 3.6 0 0 0 21 10C20.6 6 16.3 3 12 3Z" />
      <circle cx="7" cy="11" r=".8" />
      <circle cx="10" cy="7.5" r=".8" />
      <circle cx="15" cy="7.5" r=".8" />
    </>
  ),
  spark: (
    <path d="m11 3 2.2 6.8L20 12l-6.8 2.2L11 21l-2.2-6.8L2 12l6.8-2.2zM19 2l.8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8z" />
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.4" />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  layers: <path d="m2.5 8 9.5-5 9.5 5-9.5 5zm1 5 8.5 4.5 8.5-4.5m-17 4L12 22l8.5-5" />,
  stack: (
    <>
      <rect x="3" y="10" width="18" height="11" rx="2" />
      <path d="M5 7h14M7 4h10" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  hourglass: (
    <path d="M6 3h12M6 21h12M7 3v3c0 3 2.5 4 5 6-2.5 2-5 3-5 6v3m10-18v3c0 3-2.5 4-5 6 2.5 2 5 3 5 6v3M8 18h8" />
  ),
  seal: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8 12 2.6 2.6L16 9" />
    </>
  ),
  cycle: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M15 5H6a2 2 0 0 0-2 2v9" />
    </>
  ),
  hand: (
    <path d="M8.5 12V5a1.5 1.5 0 0 1 3 0v6-2a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1 3 0v4c0 4-2.8 6-6.2 6-2.5 0-4.2-.9-5.7-2.7l-4.4-5.6a1.5 1.5 0 0 1 2.2-2l2.1 1.9" />
  ),
  drive: <path d="M5 5h14l3 10H2zM2 15v4a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-4M17 17.5h2" />,
  edit: <path d="m4 20 4.5-.8L20 7.7 16.3 4 4.8 15.5zm10.2-14 3.7 3.7" />,
  check: <path d="m4 12 5 5L20 6" />,
  flag: <path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0" />,
  trash: <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0-1 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6m4 5v6m4-6v6" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  download: <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />,
  upload: <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      {ICON_PATHS[name]}
    </svg>
  );
}
