import type { CSSProperties, ReactNode } from 'react';
import { THREAD_SCREEN } from '../../engine/defaults';

/** A 393x852 logical-px screen scaled uniformly to the aperture width. */
export function LogicalScreen({ width, style, children }: { width: number; style?: CSSProperties; children: ReactNode }) {
  const scale = width / THREAD_SCREEN.width;
  const needsScale = Math.abs(scale - 1) > 1e-6;
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: THREAD_SCREEN.width,
        height: THREAD_SCREEN.height,
        transform: needsScale ? `scale(${scale})` : undefined,
        transformOrigin: needsScale ? '0 0' : undefined,
        overflow: 'hidden',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
