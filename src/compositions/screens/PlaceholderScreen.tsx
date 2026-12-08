import type { PhoneBeat, ScreenState } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { localizedString } from '../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../styles/text';
import { LogicalScreen } from './LogicalScreen';

const PREFIX = /^\s*PLACEHOLDER\b\s*[—–:-]?\s*/i;

/** The big label already says PLACEHOLDER, so a "PLACEHOLDER — reason" title shows just the reason. */
function reasonFrom(title: string): string {
  const rest = title.replace(PREFIX, '');
  if (rest === title) return title;
  const [first = '', ...others] = [...rest];
  return first.toLocaleUpperCase() + others.join('');
}

/** Honest stand-in screen: neutral, hatched, labeled. Never styled like product UI. */
export function PlaceholderCard({ title, body, width }: { title: string; body?: string; width: number }) {
  const { locale } = useFrameContext();
  const reason = reasonFrom(title);
  const text = localeTextStyle(locale);

  return (
    <LogicalScreen
      width={width}
      style={{
        background: '#eceef1',
        backgroundImage: 'repeating-linear-gradient(135deg, rgba(17, 17, 18, 0.04) 0 2px, transparent 2px 16px)',
      }}
    >
      <div
        lang={langAttr(locale)}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '96px 32px 132px',
          boxSizing: 'border-box',
          fontFamily: FONT_STACK,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            border: '2px dashed rgba(17, 17, 18, 0.22)',
            borderRadius: 28,
            padding: '34px 22px 32px',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <div style={{ fontSize: 34, lineHeight: 1, fontWeight: 700, letterSpacing: '0.06em', color: '#8a8f98' }}>
            PLACEHOLDER
          </div>
          {reason && (
            <div style={{ marginTop: 18, fontSize: 21, lineHeight: '27px', fontWeight: 600, color: '#111112', textWrap: 'balance', ...text }}>
              {reason}
            </div>
          )}
          {body && (
            <div style={{ marginTop: 10, fontSize: 16, lineHeight: '22px', fontWeight: 400, color: '#5b6068', textWrap: 'balance', ...text }}>
              {body}
            </div>
          )}
        </div>
      </div>
    </LogicalScreen>
  );
}

export function PlaceholderScreen({
  beat,
  index,
  state,
  width,
}: {
  beat: PhoneBeat;
  index: number;
  state: Extract<ScreenState, { kind: 'placeholder' }>;
  width: number;
}) {
  const { project, locale } = useFrameContext();
  const title = localizedString(project, locale, `screen:${beat.id}:${index}:title`, state.title);
  const body = localizedString(project, locale, `screen:${beat.id}:${index}:body`, state.body ?? '');
  return <PlaceholderCard title={title} body={body || undefined} width={width} />;
}

/** Small tag over a screen asset that is flagged as a placeholder. */
export function PlaceholderAssetTag({ width, text }: { width: number; text: string }) {
  return (
    <LogicalScreen width={width}>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 30, display: 'flex', justifyContent: 'center' }}>
        <span
          style={{
            maxWidth: 330,
            fontFamily: FONT_STACK,
            fontSize: 12,
            lineHeight: '16px',
            fontWeight: 600,
            letterSpacing: '0.02em',
            textAlign: 'center',
            textWrap: 'balance',
            overflowWrap: 'break-word',
            color: '#ffffff',
            background: 'rgba(17, 17, 18, 0.72)',
            borderRadius: 14,
            padding: '6px 12px',
          }}
        >
          {text}
        </span>
      </div>
    </LogicalScreen>
  );
}
