import { describe, expect, it } from 'vitest';
import { labelStyle } from './bubbleStyle';
import { bubbleMetrics } from './metrics';

describe('bubbleStyle.labelStyle', () => {
  it('preserves exact measured line height and gap while adding frosted white halo legibility', () => {
    for (const format of ['9x16', '16x9', '4x5'] as const) {
      const m = bubbleMetrics(format);
      const left = labelStyle(m, 'left', '#1E4B8F');
      const right = labelStyle(m, 'right', '#8C4A0E');
      const center = labelStyle(m, 'center', '#1E4B8F');

      expect(left.height).toBe(m.labelLineHeight);
      expect(left.lineHeight).toBe(`${m.labelLineHeight}px`);
      expect(left.marginBottom).toBe(m.labelGap);
      expect(left.color).toBe('#1E4B8F');
      expect(left.background).toBe('rgba(255, 255, 255, 0.9)');
      expect(left.backdropFilter).toContain('blur(');
      expect(left.borderRadius).toBe(9999);
      expect(left.textShadow).toContain('rgba(255, 255, 255');
      expect(left.boxShadow).toContain('rgba(255, 255, 255');

      // Indented text aligns cleanly to m.labelInset for left/right and stays symmetric for center.
      expect(Number(left.marginLeft) + Number(left.paddingLeft)).toBe(Math.round(m.labelInset));
      expect(left.marginRight).toBe(0);
      expect(Number(right.marginRight) + Number(right.paddingRight)).toBe(Math.round(m.labelInset));
      expect(right.marginLeft).toBe(0);
      expect(center.marginLeft).toBe(0);
      expect(center.marginRight).toBe(0);
    }
  });
});
