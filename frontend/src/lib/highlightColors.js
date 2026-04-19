/** Colores de resaltado (coinciden con la API). */
export const HIGHLIGHT_PALETTE = [
  {
    id: 'yellow',
    label: 'Amarillo',
    swatch: '#facc15',
    bg: 'rgba(250, 204, 21, 0.28)',
    bgSelected: 'rgba(250, 204, 21, 0.4)',
  },
  {
    id: 'lime',
    label: 'Verde lima',
    swatch: '#84cc16',
    bg: 'rgba(132, 204, 22, 0.28)',
    bgSelected: 'rgba(132, 204, 22, 0.4)',
  },
  {
    id: 'cyan',
    label: 'Cian',
    swatch: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.22)',
    bgSelected: 'rgba(34, 211, 238, 0.36)',
  },
  {
    id: 'orange',
    label: 'Naranja',
    swatch: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.28)',
    bgSelected: 'rgba(251, 146, 60, 0.42)',
  },
  {
    id: 'pink',
    label: 'Rosa',
    swatch: '#f472b6',
    bg: 'rgba(244, 114, 182, 0.26)',
    bgSelected: 'rgba(244, 114, 182, 0.38)',
  },
];

export const HIGHLIGHT_BY_ID = Object.fromEntries(HIGHLIGHT_PALETTE.map((c) => [c.id, c]));

export function verseHighlightBackground(colorId, isSelected) {
  if (!colorId) return isSelected ? 'rgba(59, 130, 246, 0.15)' : 'transparent';
  const c = HIGHLIGHT_BY_ID[colorId];
  if (!c) return isSelected ? 'rgba(59, 130, 246, 0.15)' : 'transparent';
  return isSelected ? c.bgSelected : c.bg;
}
