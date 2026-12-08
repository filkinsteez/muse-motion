import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { FontStatus } from '../../engine/contracts';
import { DEFAULT_READING_SPEED } from '../../engine/defaults';
import { listLocales, localeLabel, localeSampleText } from '../../engine/locale';
import { countGraphemes, detectScript, minReadFrames } from '../../engine/readingTime';
import { parseProject, type CardBeat, type Locale, type Project } from '../../engine/schema';
import { localizedString, resolveLines, resolveParticipant } from '../../engine/timeline';
import { loadFonts } from '../fonts';
import { FONT_FAMILIES, FONT_STACK, langAttr, localeTextStyle } from '../text';

declare global {
  interface Window { __locHarnessReady?: boolean }
}

const params = new URLSearchParams(window.location.search);
const PROJECT_URL = params.get('project') ?? '/projects/parents-school-pickup.muse.json';
const BUBBLE_MAX_WIDTH = Number(params.get('width') ?? 660);
const NARROW_WIDTH = 420;
const WRAP_VARIANTS: [string, CSSProperties][] = [
  ['phrase', {}],
  ['phrase-balance', { textWrap: 'balance' }],
  ['phrase-pretty', { textWrap: 'pretty' }],
  ['normal-balance', { wordBreak: 'normal', textWrap: 'balance' }],
];

const page: CSSProperties = { padding: 40, fontFamily: 'system-ui, sans-serif', color: '#1C1C1E', width: 2280 };
const meta: CSSProperties = { fontSize: 15, color: '#5B5F66', margin: '6px 0 22px' };
const columns: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, 740px)', gap: 30, alignItems: 'start' };
const heading: CSSProperties = { fontSize: 22, margin: '36px 0 14px' };

function pill(maxWidth: number, fontFamily = FONT_STACK): CSSProperties {
  return {
    display: 'inline-block',
    maxWidth,
    boxSizing: 'border-box',
    padding: '22px 30px',
    borderRadius: 40,
    background: '#EEEFF1',
    fontFamily,
    fontSize: 40,
    lineHeight: 1.25,
    outline: '1px dashed #c4c7cc',
  };
}

function Bubble({ locale, text, label, maxWidth = BUBBLE_MAX_WIDTH, style }: { locale: Locale; text: string; label?: string; maxWidth?: number; style?: CSSProperties }) {
  return (
    <div lang={langAttr(locale)}>
      {label ? <div style={{ fontFamily: FONT_STACK, fontSize: 24, color: '#5B5F66', margin: '0 0 8px 6px' }}>{label}</div> : null}
      <div style={{ ...pill(maxWidth), ...localeTextStyle(locale), ...style }}>{text}</div>
    </div>
  );
}

function ReadMeta({ project, locale, text, visible }: { project: Project; locale: Locale; text: string; visible?: number }) {
  const speed = project.readingSpeed ?? DEFAULT_READING_SPEED;
  const need = minReadFrames(text, locale, project.fps, speed);
  const verdict = visible === undefined ? '' : visible >= need ? ` · on screen ${visible} f ✓` : ` · on screen ${visible} f ✗ too brief`;
  return (
    <div style={meta}>
      {countGraphemes(text, locale)} graphemes · {detectScript(text)} · min read {need} f ({(need / project.fps).toFixed(1)} s){verdict}
    </div>
  );
}

function LocaleColumn({ project, locale }: { project: Project; locale: Locale }) {
  const rows: ReactNode[] = [];
  for (const beat of project.beats) {
    if (beat.enabled === false) continue;
    if (beat.type === 'scene') {
      for (const line of resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames)) {
        rows.push(
          <div key={`${beat.id}:${line.id}`}>
            <Bubble locale={locale} text={line.text} label={line.speaker.ownerLabel} />
            <ReadMeta project={project} locale={locale} text={line.text} visible={Math.min(line.outFrame, beat.durationFrames) - line.inFrame} />
          </div>,
        );
      }
    }
    if (beat.type === 'phone') {
      beat.screen.forEach((state, index) => {
        if (state.kind === 'thread') {
          for (const line of resolveLines(project, state.conversation, locale, beat.screenStartFrame + (state.conversationStart ?? 0), beat.durationFrames)) {
            rows.push(
              <div key={`${beat.id}:${index}:${line.id}`}>
                <Bubble locale={locale} text={line.text} label={`${line.speaker.ownerLabel} (thread)`} />
                <ReadMeta project={project} locale={locale} text={line.text} visible={beat.durationFrames - line.inFrame} />
              </div>,
            );
          }
        }
        if (state.kind === 'placeholder') {
          const title = localizedString(project, locale, `screen:${beat.id}:${index}:title`, state.title);
          const body = localizedString(project, locale, `screen:${beat.id}:${index}:body`, state.body ?? '');
          rows.push(
            <div key={`${beat.id}:${index}`} style={{ marginBottom: 22 }}>
              <Bubble locale={locale} text={`${title}\n${body}`} label="Placeholder screen" style={{ whiteSpace: 'pre-line', fontSize: 28, background: '#FFF4D6' }} />
            </div>,
          );
        }
      });
    }
    if (beat.type === 'card') {
      const text = localizedString(project, locale, `card:${beat.id}`, beat.text);
      rows.push(
        <div key={beat.id}>
          <Bubble locale={locale} text={text} label="End card" style={{ background: '#ffffff', outline: '1px solid #111112', fontWeight: 500 }} />
          <ReadMeta project={project} locale={locale} text={text} visible={beat.durationFrames - (beat.fadeInFrames ?? 0)} />
        </div>,
      );
    }
  }
  return (
    <section>
      <h2 style={{ fontSize: 26, margin: '0 0 18px' }}>
        {localeLabel(locale)} <span style={{ color: '#5B5F66', fontWeight: 400 }}>{locale}</span>
      </h2>
      {rows}
    </section>
  );
}

function JapaneseChecks({ project }: { project: Project }) {
  const locale = 'ja-JP';
  if (!project.locales[locale]) return null;
  const lines = project.conversations.flatMap((c) => c.lines.map((line) => project.locales[locale]?.text[line.id] ?? line.text));
  const sample = lines[0] ?? '';
  const cardBeat = project.beats.find((beat): beat is CardBeat => beat.type === 'card');
  const card = cardBeat ? localizedString(project, locale, `card:${cardBeat.id}`, cardBeat.text) : '';
  const agent = project.participants.find((p) => p.kind === 'agent');
  const owner = agent ? resolveParticipant(project, agent.id, locale).ownerLabel : '';
  return (
    <section>
      <h2 style={heading}>Japanese wrapping at {NARROW_WIDTH}px: word-break normal (left) vs auto-phrase + strict (right)</h2>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(2, ${NARROW_WIDTH + 40}px)`, gap: 30 }}>
        {lines.map((text) => [
          <Bubble key={`n:${text}`} locale={locale} text={text} maxWidth={NARROW_WIDTH} style={{ wordBreak: 'normal', lineBreak: 'auto', marginBottom: 18 }} />,
          <Bubble key={`p:${text}`} locale={locale} text={text} maxWidth={NARROW_WIDTH} style={{ marginBottom: 18 }} />,
        ])}
      </div>
      <h2 style={heading}>
        text-wrap at {NARROW_WIDTH}px: auto-phrase · auto-phrase + balance · auto-phrase + pretty · normal + balance
      </h2>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(4, ${NARROW_WIDTH + 40}px)`, gap: 30 }}>
        {[...lines, card].flatMap((text) =>
          WRAP_VARIANTS.map(([key, style]) => <Bubble key={`${key}:${text}`} locale={locale} text={text} maxWidth={NARROW_WIDTH} style={{ ...style, marginBottom: 18 }} />),
        )}
      </div>
      <h2 style={heading}>Glyph fallback: FONT_STACK · Noto Sans JP only · system serif (what a missing Noto would look like)</h2>
      <div style={{ display: 'flex', gap: 30 }} lang="ja-JP">
        {[FONT_STACK, `"${FONT_FAMILIES.notoSansJp}"`, 'serif'].map((family) => (
          <div key={family} style={{ ...pill(BUBBLE_MAX_WIDTH, family), ...localeTextStyle(locale) }}>
            {sample} {owner}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Mirrors CardBeat's 9x16 type (64px, 600, balance, max 13em) so end-card wraps can be checked per locale. */
function CardChecks({ project }: { project: Project }) {
  const cardBeat = project.beats.find((beat): beat is CardBeat => beat.type === 'card');
  if (!cardBeat) return null;
  const texts: [Locale, string][] = listLocales(project).map((locale) => [locale, localizedString(project, locale, `card:${cardBeat.id}`, cardBeat.text)]);
  for (const candidate of params.getAll('ja')) texts.push(['ja-JP', candidate]);
  return (
    <section>
      <h2 style={heading}>End card at 9x16 size (64px · 600 · balance · max 832px); extra ?ja= candidates last</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 30 }}>
        {texts.map(([locale, text], index) => (
          <div key={`${locale}:${index}`} style={{ width: 900, padding: '40px 0', outline: '1px dashed #c4c7cc', display: 'flex', justifyContent: 'center' }}>
            <p
              lang={langAttr(locale)}
              style={{
                margin: 0,
                maxWidth: 64 * 13,
                fontFamily: FONT_STACK,
                fontSize: 64,
                lineHeight: 1.12,
                fontWeight: 600,
                letterSpacing: '-0.015em',
                textAlign: 'center',
                color: '#111112',
                textWrap: 'balance',
                ...localeTextStyle(locale),
              }}
            >
              {text}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function LatinChecks({ project }: { project: Project }) {
  const card = project.beats.find((beat): beat is CardBeat => beat.type === 'card');
  const text = card?.text ?? 'Get more done together, with Muse.';
  return (
    <section>
      <h2 style={heading}>Latin: Optimistic AI VF · Inter Variable (fallback)</h2>
      <div style={{ display: 'flex', gap: 30 }}>
        {[`"${FONT_FAMILIES.optimistic}", serif`, `"${FONT_FAMILIES.inter}", serif`].map((family) => (
          <div key={family} style={pill(BUBBLE_MAX_WIDTH, family)}>
            {text} 1:30 Dan’s Muse — Ää Öö Üü ß
          </div>
        ))}
      </div>
    </section>
  );
}

function Harness() {
  const [project, setProject] = useState<Project>();
  const [fonts, setFonts] = useState<FontStatus[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    (async () => {
      const response = await fetch(PROJECT_URL, { cache: 'no-store' });
      const loaded = parseProject(await response.json());
      setProject(loaded);
      setFonts(await loadFonts({ text: listLocales(loaded).map((locale) => localeSampleText(loaded, locale)).join('') }));
    })().catch((e: unknown) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (!project || !fonts) return;
    requestAnimationFrame(() => requestAnimationFrame(() => (window.__locHarnessReady = true)));
  }, [project, fonts]);

  if (error) return <pre style={{ color: '#b00020', padding: 40 }}>{error}</pre>;
  if (!project || !fonts) return <div style={page}>Loading…</div>;
  return (
    <div style={page}>
      <h1 style={{ fontSize: 28, margin: '0 0 6px' }}>Localization harness · {project.name}</h1>
      <div style={{ ...meta, fontSize: 18 }}>
        Fonts: {fonts.map((f) => `${f.family} ${f.loaded ? '✓ loaded' : '✗ missing'}`).join(' · ')} · bubble max width {BUBBLE_MAX_WIDTH}px · 40px type
      </div>
      <div style={columns}>
        {listLocales(project).map((locale) => (
          <LocaleColumn key={locale} project={project} locale={locale} />
        ))}
      </div>
      <JapaneseChecks project={project} />
      <CardChecks project={project} />
      <LatinChecks project={project} />
    </div>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('loc-text.html is missing #root');
createRoot(container).render(<Harness />);
