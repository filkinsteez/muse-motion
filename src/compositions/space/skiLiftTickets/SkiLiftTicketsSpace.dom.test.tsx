import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { CONFETTI_PIECES, evaluateConfettiPiece } from './artwork';
import { SKI_LIFT_COPY } from './copy';
import { SCROLL_DISTANCE_PX, SkiLiftTicketsSpace, type SkiLiftTicketsSpaceProps } from './SkiLiftTicketsSpace';
import { confettiElapsedSeconds } from './timeline';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(overrides: Partial<SkiLiftTicketsSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('ski lift dom');
  const props: SkiLiftTicketsSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'payoff-phone',
    ...overrides,
  };
  act(() => root.render(<SkiLiftTicketsSpace {...props} />));
  return container.querySelector('[data-space-screen="ski-lift-tickets"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-ski-lift="${name}"]`);

describe('SkiLiftTicketsSpace', () => {
  it('renders Phase 1 confirm card, morphs to Booked ✓, then transitions to scrolled Ski weekend Space', () => {
    // Phase 1 settled confirm card (f0..f16) — no floating top pill bar
    const f0 = render({ frame: 0 });
    expect(f0.style.width).toBe('393px');
    expect(f0.style.height).toBe('852px');
    const confirmPhase = part(f0, 'confirm-phase');
    expect(confirmPhase).not.toBeNull();
    expect(confirmPhase?.textContent).not.toContain(SKI_LIFT_COPY.musesConnected);
    expect(confirmPhase?.textContent).not.toContain(SKI_LIFT_COPY.dates);
    expect(confirmPhase?.style.top).toBe('86px');
    expect(part(f0, 'space-phase')).toBeNull();
    expect(part(f0, 'cta-confirm')?.textContent).toBe(SKI_LIFT_COPY.ctaConfirm);
    expect(part(f0, 'cta-booked')).toBeNull();

    // Phase 1 tap press (f19 = peak of f16..f22)
    const f19 = render({ frame: 19 });
    expect(part(f19, 'cta')?.style.transform).toContain('scale(');

    // Phase 1 confirmed hold (f40)
    const f40 = render({ frame: 40 });
    expect(part(f40, 'cta-confirm')).toBeNull();
    expect(part(f40, 'cta-booked')?.textContent).toContain('Booked');
    expect(part(f40, 'cta-booked')?.querySelector('svg')).not.toBeNull();
    expect(part(f40, 'booked-note')?.textContent).toBe(SKI_LIFT_COPY.bookedNote);

    // Phase 2 settled space (f92)
    const f92 = render({ frame: 92 });
    expect(part(f92, 'confirm-phase')).toBeNull();
    expect(part(f92, 'space-phase')).not.toBeNull();
    expect(part(f92, 'hero-banner')).not.toBeNull();
    expect(part(f92, 'space-scroll')?.style.transform).toBe(`translateY(-${SCROLL_DISTANCE_PX}px)`);
    expect(part(f92, 'lift-booked')?.textContent).toContain('Booked');
    expect(part(f92, 'lift-booked')?.querySelector('svg')).not.toBeNull();
    expect(part(f92, 'day1')).not.toBeNull();
    expect(part(f92, 'day2')).not.toBeNull();
    expect(part(f92, 'day3')).not.toBeNull();
  });

  it('uses only 2D transforms and auto font-smoothing (no translate3d / antialiased)', () => {
    const project = createEmptyProject('ski lift markup');
    for (const frame of [0, 19, 30, 49, 68, 92]) {
      const html = renderToStaticMarkup(
        <SkiLiftTicketsSpace
          frame={frame}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel={false}
        />,
      );
      expect(html).toContain('-webkit-font-smoothing:auto');
      expect(html).not.toContain('-webkit-font-smoothing:antialiased');
      expect(html).not.toContain('translate3d');
      expect(html).not.toContain('translateZ');
    }
  });

  it('localizes copy via space:<beatId>:<key> overrides and wires cleanly into SharedSpace', () => {
    const project = createEmptyProject('ski lift copy');
    const strings = project.locales[project.defaultLocale].strings;
    strings[spaceStringKey('payoff-phone', 'confirmTitle')] = 'リフト券を確認';
    strings[spaceStringKey('payoff-phone', 'liftBooked')] = '予約済み ✓';

    const confirmScreen = render({ project, animate: false, state: 'confirm' });
    expect(part(confirmScreen, 'confirm-card')?.textContent).toContain('リフト券を確認');

    const spaceScreen = render({ project, animate: false, state: 'space' });
    expect(part(spaceScreen, 'lift-booked')?.textContent).toBe('予約済み');

    act(() =>
      root.render(
        <SharedSpace
          frame={92}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          space="ski-lift-tickets"
        />,
      ),
    );
    expect(container.querySelector('[data-space-screen="ski-lift-tickets"]')).not.toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });

  it('animates deterministic confetti continuously without ever freezing mid-air, then exits cleanly', () => {
    // Hidden before confirm burst (f0..f25)
    expect(part(render({ frame: 0 }), 'confetti-burst')).toBeNull();
    expect(part(render({ frame: 25 }), 'confetti-burst')).toBeNull();

    // Active right after Booked ✓ pops (f26) and keeps moving through Phase 1 hold (f36..f44) & handoff (f44..f60)
    expect(part(render({ frame: 27 }), 'confetti-burst')?.querySelectorAll('[data-confetti-piece]').length).toBeGreaterThan(10);

    // Every visible piece moves & rotates on EVERY consecutive frame (zero mid-air freeze),
    // and strictly descends downward after apex across the Phase 1 hold (f36..f44) & handoff (f44..f64)
    for (let f = 26; f <= 66; f++) {
      const t0 = confettiElapsedSeconds(f, 24);
      const t1 = confettiElapsedSeconds(f + 1, 24);
      for (const piece of CONFETTI_PIECES) {
        const s0 = evaluateConfettiPiece(piece, t0);
        const s1 = evaluateConfettiPiece(piece, t1);
        if (s0 && s1) {
          const dist = Math.hypot(s1.x - s0.x, s1.y - s0.y);
          expect(dist).toBeGreaterThan(0.2);
          expect(Math.abs(s1.rotDeg - s0.rotDeg)).toBeGreaterThan(5);
          if (f >= 36) {
            expect(s1.y - s0.y).toBeGreaterThan(1.5);
          }
        }
      }
    }

    // While all 24 pieces are active post-apex (f35..f56), mean y descends monotonically;
    // every piece exits well past the 16:9 viewport bottom (y > 605) before fading out
    const meanY = (frame: number) => {
      const t = confettiElapsedSeconds(frame, 24);
      const ys = CONFETTI_PIECES.map((piece) => evaluateConfettiPiece(piece, t)?.y).filter((y): y is number => y !== undefined);
      expect(ys.length).toBe(CONFETTI_PIECES.length);
      return ys.reduce((a, b) => a + b, 0) / ys.length;
    };
    let prevY = meanY(35);
    for (let f = 36; f <= 56; f++) {
      const y = meanY(f);
      expect(y).toBeGreaterThan(prevY);
      prevY = y;
    }
    for (const piece of CONFETTI_PIECES) {
      const nearEnd = evaluateConfettiPiece(piece, piece.delay + piece.lifespan - 0.06);
      expect(nearEnd).not.toBeNull();
      expect(nearEnd!.y).toBeGreaterThan(605);
    }

    // Determinism check: identical inputs yield identical samples
    expect(evaluateConfettiPiece(CONFETTI_PIECES[0]!, 0.65)).toEqual(evaluateConfettiPiece(CONFETTI_PIECES[0]!, 0.65));

    // Cleanly finished & unmounted well before beat end (f75..f119)
    expect(part(render({ frame: 75 }), 'confetti-burst')).toBeNull();
    expect(part(render({ frame: 119 }), 'confetti-burst')).toBeNull();
  });
});
