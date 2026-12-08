import type { FormatId, Rect } from './schema';

export interface FormatSpec { id: FormatId; label: string; width: number; height: number; safe: { top: number; right: number; bottom: number; left: number } }

export const FORMAT_IDS: FormatId[] = ['9x16', '16x9', '4x5'];

export const FORMATS: Record<FormatId, FormatSpec> = {
  '9x16': { id: '9x16', label: '9:16 vertical', width: 1080, height: 1920, safe: { top: 250, right: 170, bottom: 430, left: 65 } },
  '16x9': { id: '16x9', label: '16:9 landscape', width: 1920, height: 1080, safe: { top: 54, right: 96, bottom: 54, left: 96 } },
  '4x5': { id: '4x5', label: '4:5 portrait', width: 1080, height: 1350, safe: { top: 60, right: 60, bottom: 60, left: 60 } },
};

export function getFormat(id: FormatId): FormatSpec {
  const format = FORMATS[id];
  if (!format) throw new Error(`Unknown format: ${String(id)}`);
  return format;
}

export function safeRect(id: FormatId): Rect {
  const { width, height, safe } = getFormat(id);
  return { x: safe.left, y: safe.top, width: width - safe.left - safe.right, height: height - safe.top - safe.bottom };
}
