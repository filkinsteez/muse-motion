// Data colors for inline styles (timeline blocks, speakers, stage guides). Chrome colors come from the
// Tailwind tokens in src/ui/editor.css.

export const C = {
  accent: '#7aa2ff',
  accentSoft: 'rgba(122, 162, 255, 0.16)',
  accentLine: 'rgba(122, 162, 255, 0.55)',
  error: '#ff6b6b',
  errorSoft: 'rgba(255, 107, 107, 0.14)',
  playhead: '#ff5468',
  zone: '#ffb547',
} as const;

/** UI-only speaker colors (stable by participant index); bubble colors in the video come from the project. */
export const SPEAKER_COLORS = ['#7aa2ff', '#f6a96b', '#6fd6a0', '#f28fb6', '#b69cff', '#5fd0e0', '#e8d36b'];

export const BEAT_COLORS = {
  phone: { fill: '#1d3550', border: '#3a6ea8', text: '#cfe3ff' },
  scene: { fill: '#2d2547', border: '#6b56b8', text: '#e2d9ff' },
  card: { fill: '#2a2f22', border: '#6d7d45', text: '#e7f0cf' },
} as const;

export const DEVICE_OVERLAY_COLORS = {
  fill: '#163847',
  border: '#2f8ea8',
  text: '#c8f0ff',
} as const;
