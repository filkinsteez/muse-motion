import type { Rect } from '../../engine/schema';
import { clamp } from '../../engine/easing';

/**
 * Soft ellipse where the device meets a surface. It stays at the rest position and darkens as the
 * device closes the last quarter of its height of travel, so it fades in on arrival and out on exit.
 */
export function ContactShadow({ body, distance }: { body: Rect; distance: number }) {
  const near = clamp(1 - distance / (body.height * 0.25), 0, 1);
  if (near <= 0) return null;
  const width = body.width * 0.9;
  const height = body.height * 0.045;
  return (
    <div
      style={{
        position: 'absolute',
        left: body.x + (body.width - width) / 2,
        top: body.y + body.height - height / 2,
        width,
        height,
        borderRadius: '50%',
        background: 'radial-gradient(closest-side, rgba(0, 0, 0, 0.3), rgba(0, 0, 0, 0.12) 60%, rgba(0, 0, 0, 0) 100%)',
        opacity: near * near,
      }}
    />
  );
}
