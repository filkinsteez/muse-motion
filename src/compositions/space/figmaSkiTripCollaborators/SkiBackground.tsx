import { VIDEO_LOCALES, screenText } from '../../../engine/videoCopy';
import type { AssetUrl } from '../familyHub/parts';
import { Img, SKI_TRIP_ASSETS } from './parts';

const tiles = [
  ['BASE', 'Truckee'],
  ['DRIVE', '~200 mi\n~4 hrs'],
  ['PASSES', 'Saturday\nSunday'],
];

// The US Figma capture contains flattened text. Use its cleaned landscape behind live type for other markets.
export function SkiBackground({ locale, assetUrl }: { locale: string; assetUrl: AssetUrl }) {
  if (!VIDEO_LOCALES.some(tag => tag === locale)) {
    return <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.space} x={0} y={0} w={393} h={852} />;
  }
  const copy = (source: string) => screenText(locale, source);
  return (
    <div style={{ position: 'absolute', inset: 0, color: 'white', background: '#081c26' }}>
      <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.landscape} x={0} y={0} w={393} h={598} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(transparent 43%, #081c2655 53%, #081c26 70%)' }} />
      <div style={{ position: 'absolute', top: 124, left: 18, color: '#ffffffbf' }}>
        <div style={{ fontSize: 96, fontWeight: 300, lineHeight: '110px' }}>2°</div>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{copy('H: 50°  L: 24°')}</div>
      </div>
      <div style={{ position: 'absolute', top: 394, left: 18, right: 18, fontWeight: 700 }}>
        <div style={{ fontSize: locale === 'en-GB' ? 36 : 29, lineHeight: '43px', letterSpacing: -1 }}>{copy('Weekend Ski Trip')}</div>
        <div style={{ marginTop: 14, fontSize: 20 }}>LAKE TAHOE</div>
        <div style={{ marginTop: 10, fontSize: 18 }}>{copy('FRI JAN 8 – SUN JAN 10, 2027')}</div>
        <div style={{ marginTop: 10, fontSize: 16, fontWeight: 400, lineHeight: '22px' }}>
          {copy('San Francisco → Truckee. Palisades on Saturday, Northstar on Sunday, home Sunday night.')}
        </div>
      </div>
      <div style={{ position: 'absolute', top: 625, left: 18, right: 18, display: 'flex', gap: 12 }}>
        {tiles.map(([label, value]) => (
          <div key={label} style={{ flex: 1, padding: '15px 11px', borderRadius: 14, background: '#ffffff10' }}>
            <div style={{ color: '#bacad6', letterSpacing: 1.5, fontSize: 11 }}>{copy(label)}</div>
            <div style={{ marginTop: 5, fontSize: 16, fontWeight: 600, whiteSpace: 'pre-line' }}>{copy(value)}</div>
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', top: 772, left: 18, fontSize: 30, fontWeight: 700 }}>{copy('The weekend')}</div>
    </div>
  );
}
