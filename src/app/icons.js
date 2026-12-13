const paths = {
  translator: 'M3 5h12M9 2v3M12 5c-1 6-4 9-9 11M5 9c1 2 3 4 6 5m1 7 5-12 5 12m-8-4h6',
  proposals: 'M5 3h9l5 5v13H5z M14 3v6h5M8 13h8m-8 4h6',
  glossary: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  packs: 'M12 2 2 7.5V17l10 5 10-5V7.5zM2 7.5l10 5 10-5M12 12.5V22M7 5l10 5v4',
  evaluation: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  swap: 'M4 8h16l-4-4M20 16H4l4 4',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  close: 'M6 6l12 12M6 18 18 6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  import: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  compare: 'M3 4h7v16H3zM14 4h7v16h-7z',
  tune: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z M8 12l3 3 5-6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  plus: 'M4 12h16M12 4v16',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  check: 'M4 12l5 5L20 6',
};

export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
