import {
  Accordion,
  AccordionItem,
  AccordionItemHeader,
  AccordionItemPanel,
  AccordionItemTitle,
  ActionButton,
  Picker,
  PickerItem,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
} from '@react-spectrum/s2';
import type { Key } from '@react-types/shared';
import { CrosshairIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { CARD_DEFAULT_MARK_SIZE, CARD_DEFAULT_REVEAL_SEC, CARD_WORDMARK_KINDS } from '../../compositions/beats/CardBeat';
import { DEFAULT_CARD_PLATE_TEXT_POS, defaultCardTextPos, getCardPlateCrop, getCardPlateFit } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import type {
  CardBeat,
  CardPlateAspect,
  CardPlateCrop,
  CardPlateStyle,
  CardPlateTreatment,
  CardReveal,
  CardWordmark,
  PlateFit,
  Project,
} from '../../engine/schema';
import { getAsset } from '../../engine/timeline';
import { update } from '../../editor/actions';
import { cardUsesWordmark, editBeat, ensureWordmarkPreviewFrame } from '../../editor/inspector/common';
import { MediaSlot } from '../../editor/inspector/MediaSlot';
import { setCardPlate } from '../../editor/model/drop';
import { getCardHeadline, isBaseLocale, setCardHeadline, setStringOverride, stringKeys, stringOverride } from '../../editor/model/edit';
import { assetName } from '../../editor/panels/AssetsPanel';
import { useEditor, useProject } from '../../editor/store';
import { AutoTextArea, DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { ColorSwatchInput } from './PhoneClipS2';
import { hasActiveBeatTransition, TransitionControlsS2, useTransitionSectionFocus } from './TransitionControlsS2';

type MarkMode = 'none' | 'muses' | 'single';

/** Picks up to 2 avatar asset IDs for the active scene Muses (falling back to any agent avatars or images). */
function defaultMuseAvatarIds(project: Project): string[] {
  const valid = new Set(project.assets.filter((a) => a.kind === 'avatar' || a.kind === 'image').map((a) => a.id));
  const ids: string[] = [];
  const push = (id: string | undefined) => {
    if (id && valid.has(id) && !ids.includes(id)) ids.push(id);
  };
  for (const b of project.beats) {
    if (b.type !== 'scene' || b.enabled === false) continue;
    const conv = project.conversations.find((c) => c.id === b.conversation);
    for (const pid of conv?.participants ?? []) {
      const p = project.participants.find((x) => x.id === pid);
      if (p?.kind === 'agent') push(p.avatar);
    }
  }
  for (const p of project.participants) {
    if (p.kind === 'agent') push(p.avatar);
  }
  for (const a of project.assets) {
    if (a.kind === 'avatar') push(a.id);
  }
  for (const a of project.assets) {
    if (a.kind === 'image') push(a.id);
  }
  return ids.slice(0, 2);
}

export function CardClipS2({ beat }: { beat: CardBeat }) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const format = getFormat(formatId);
  const fps = project.fps;
  const edit = (fn: (b: CardBeat) => void, key?: string) => editBeat<CardBeat>(beat.id, fn, key);

  const [expandedKeys, setExpandedKeys] = useState<Set<Key>>(() => {
    const keys: Key[] = ['content', 'wordmark', 'plate', 'transform'];
    if (hasActiveBeatTransition(beat)) keys.push('transitions');
    return new Set(keys);
  });
  useTransitionSectionFocus(beat.id, setExpandedKeys);

  const baseLocale = isBaseLocale(project, locale);
  const strKey = stringKeys.card(beat.id);
  const override = stringOverride(project, locale, strKey) ?? '';
  const headline = getCardHeadline(beat, formatId);

  const plate = getAsset(project, beat.plate);
  const plateStyle: CardPlateStyle = beat.plateStyle ?? 'full';
  const inlinePlatesHidden = plateStyle === 'inline' && beat.showInlinePlates === false;
  const plateTreatment: CardPlateTreatment = beat.plateTreatment ?? 'borderless';
  const plateAspect: CardPlateAspect = beat.plateAspect ?? 'pill';
  const plateFit = getCardPlateFit(beat, format);
  const plateCentered = plateFit.offsetX === 0 && plateFit.offsetY === 0;
  const hasPlateFitOverride = !!beat.plateLayout?.[formatId];
  const pillStyle: 'bubble' | 'inline' = plateStyle === 'inline' ? 'inline' : 'bubble';
  const plateCrop = getCardPlateCrop(beat, pillStyle);
  const hasPillOverride = !!beat.plateCrop || beat.plateSize !== undefined || !!beat.plateTreatment || !!beat.plateAspect;
  const maxTrimFrames = plate?.frameCount ? Math.max(beat.durationFrames, plate.frameCount - 1) : Math.max(beat.durationFrames, fps * 15);
  const setPlateFit = (patch: Partial<PlateFit>, key: string) =>
    edit((b) => {
      b.plateLayout = {
        ...(b.plateLayout ?? {}),
        [formatId]: { ...getCardPlateFit(b, format), ...patch },
      };
    }, `cardPlateFit:${formatId}:${key}`);
  const setPlateCrop = (patch: Partial<CardPlateCrop>, key: string) =>
    edit((b) => {
      const style: 'bubble' | 'inline' = b.plateStyle === 'inline' ? 'inline' : 'bubble';
      b.plateCrop = { ...getCardPlateCrop(b, style), ...patch };
    }, `cardPlateCrop:${key}`);

  const fontScalePct = Math.round((beat.fontScales?.[formatId] ?? beat.fontScale ?? 1) * 100);
  const hasFormatFontScale = beat.fontScales?.[formatId] !== undefined;
  const formatLabel = formatId.replace('x', ':');
  const reveal: CardReveal = beat.reveal ?? 'words';
  const defaultRevealFrames = Math.max(1, Math.round(fps * CARD_DEFAULT_REVEAL_SEC));
  const revealFrames = beat.fadeInFrames ?? defaultRevealFrames;

  const markChoices = project.assets.filter((a) => a.kind === 'avatar' || a.kind === 'image');
  const markAssets = beat.mark?.assets ?? [];
  const markMode: MarkMode = markAssets.length >= 2 ? 'muses' : markAssets.length === 1 ? 'single' : 'none';
  const markSize = beat.mark?.size ?? CARD_DEFAULT_MARK_SIZE;

  const setMarkMode = (mode: MarkMode) => {
    if (mode === 'none') {
      edit((b) => void delete b.mark);
      return;
    }
    const defaults = defaultMuseAvatarIds(project);
    if (defaults.length === 0) return;
    if (mode === 'single') {
      const first = markAssets[0] ?? defaults[0];
      edit((b) => {
        b.mark = { assets: [first], ...(b.mark?.size ? { size: b.mark.size } : {}) };
      });
    } else {
      const pair =
        markAssets.length >= 2
          ? markAssets.slice(0, 2)
          : defaults.length >= 2
            ? defaults.slice(0, 2)
            : [defaults[0], defaults[0]];
      edit((b) => {
        b.mark = { assets: pair, ...(b.mark?.size ? { size: b.mark.size } : {}) };
      });
    }
  };

  const showWordmark = cardUsesWordmark(beat);
  const wordmark = beat.wordmark;
  const wordmarkAsset = getAsset(project, wordmark?.asset);
  const wordmarkScalePct = Math.round((wordmark?.scale ?? 1) * 100);
  const wordmarkOffsetPct = Math.round((wordmark?.offsetY ?? 0) * 1000) / 10;
  const hasWordmarkTweak = wordmark?.scale !== undefined || wordmark?.offsetY !== undefined;
  const setWordmark = (fn: (w: CardWordmark) => void, key: string) => {
    ensureWordmarkPreviewFrame(beat.id);
    edit((b) => {
      if (!b.wordmark) return;
      const next = { ...b.wordmark };
      fn(next);
      b.wordmark = next;
    }, `wordmark:${key}`);
  };

  const setMarkAsset = (slot: 0 | 1, assetId: string) =>
    edit((b) => {
      const next = [...(b.mark?.assets ?? [])];
      next[slot] = assetId;
      b.mark = { ...(b.mark ?? {}), assets: next.filter(Boolean).slice(0, 2) };
    });

  const defaultPos = defaultCardTextPos(beat, format);
  const pos = beat.positions?.[formatId] ?? defaultPos;
  const moved = !!beat.positions?.[formatId] && (Math.abs(pos.x - defaultPos.x) >= 1 || Math.abs(pos.y - defaultPos.y) >= 1);

  const setPos = (next: { x: number; y: number }, key: string) =>
    edit((b) => {
      const positions = { ...(b.positions ?? {}) };
      if (Math.abs(next.x - defaultPos.x) < 1 && Math.abs(next.y - defaultPos.y) < 1) {
        delete positions[formatId];
      } else {
        positions[formatId] = { x: Math.round(next.x), y: Math.round(next.y) };
      }
      if (Object.keys(positions).length) b.positions = positions;
      else delete b.positions;
    }, `pos:${formatId}:${key}`);

  return (
    <Accordion
      allowsMultipleExpanded
      density="compact"
      size="S"
      expandedKeys={expandedKeys}
      onExpandedChange={setExpandedKeys}
      UNSAFE_className="s2-accordion"
    >
      {/* 1. Content */}
      <AccordionItem id="content" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>Content</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body">
            {!baseLocale && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="s2-base-ref" style={{ flex: 1 }}>
                  {project.defaultLocale} · {headline || '—'}
                </span>
                {override && (
                  <button
                    type="button"
                    className="s2-icon-btn"
                    aria-label={`Clear ${locale} override`}
                    onClick={() => update((d) => setStringOverride(d, locale, strKey, ''), { key: `str:${locale}:card:${beat.id}` })}
                  >
                    <XIcon size={12} />
                  </button>
                )}
              </div>
            )}

            <AutoTextArea
              ariaLabel="Card copy"
              value={baseLocale ? headline : override}
              placeholder={baseLocale ? 'Card copy…' : headline}
              lang={locale}
              override={!baseLocale && override !== ''}
              minRows={3}
              onChange={(v) => {
                if (baseLocale) edit((b) => setCardHeadline(b, formatId, v), 'text');
                else update((d) => setStringOverride(d, locale, strKey, v), { key: `str:${locale}:card:${beat.id}` });
              }}
            />

            {/* Per-format typography size */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {hasFormatFontScale && (
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Size · {formatLabel}</span>
                  <ActionButton
                    isQuiet
                    size="XS"
                    data-testid="card-size-reset"
                    onPress={() =>
                      edit((b) => {
                        if (!b.fontScales) return;
                        delete b.fontScales[formatId];
                        if (Object.keys(b.fontScales).length === 0) delete b.fontScales;
                      })
                    }
                  >
                    Reset
                  </ActionButton>
                </div>
              )}
              <DialGroup testId="card-size-dial">
                <DialScrub
                  label={`Size · ${formatLabel}`}
                  value={fontScalePct}
                  min={50}
                  max={200}
                  step={5}
                  unit="%"
                  testId="dial-card-size"
                  onChange={(pct) =>
                    edit((b) => {
                      const next = Math.max(0.4, Math.min(2.5, Math.round(pct) / 100));
                      const base = b.fontScale ?? 1;
                      const scales = { ...(b.fontScales ?? {}) };
                      if (Math.abs(next - base) < 0.001) delete scales[formatId];
                      else scales[formatId] = next;
                      if (Object.keys(scales).length) b.fontScales = scales;
                      else delete b.fontScales;
                    }, `fontScale:${formatId}`)
                  }
                />
              </DialGroup>
            </div>

            {/* Reveal style + duration */}
            <div className="s2-subsection">
              <div className="s2-subhead">
                <span className="s2-subhead-label">Reveal</span>
              </div>
              <SegmentedControl
                aria-label="Reveal preset"
                isJustified
                UNSAFE_className="s2-seg-compact"
                UNSAFE_style={{ width: '100%' }}
                selectedKey={reveal}
                data-testid="card-reveal-mode"
                onSelectionChange={(k) => {
                  const next = String(k) as CardReveal;
                  edit((b) => {
                    if (next === 'words') delete b.reveal;
                    else b.reveal = next;
                  });
                }}
              >
                <SegmentedControlItem id="staccato">Staccato</SegmentedControlItem>
                <SegmentedControlItem id="words">Float</SegmentedControlItem>
                <SegmentedControlItem id="fade">Fade</SegmentedControlItem>
                <SegmentedControlItem id="none">None</SegmentedControlItem>
              </SegmentedControl>

              {reveal !== 'none' && (
                <DialGroup>
                  <DialSecondsScrub
                    label="Reveal start"
                    frames={beat.revealStartFrame ?? 0}
                    fps={fps}
                    minFrames={0}
                    maxFrames={Math.max(1, beat.durationFrames - 1)}
                    testId="dial-card-reveal-start"
                    onChange={(v) =>
                      edit((b) => {
                        if (v > 0) b.revealStartFrame = v;
                        else delete b.revealStartFrame;
                      }, 'revealStart')
                    }
                  />
                  <DialSecondsScrub
                    label="Reveal duration"
                    frames={revealFrames}
                    fps={fps}
                    minFrames={1}
                    maxFrames={beat.durationFrames}
                    testId="dial-card-reveal-duration"
                    onChange={(v) => edit((b) => (b.fadeInFrames = v), 'fade')}
                  />
                </DialGroup>
              )}
            </div>

            {/* Optional avatar / Muse mark lockup */}
            <div className="s2-subsection" data-testid="card-mark-section">
              <div className="s2-subhead">
                <span className="s2-subhead-label">Mark</span>
              </div>
              <SegmentedControl
                aria-label="Card mark lockup"
                isJustified
                UNSAFE_className="s2-seg-compact"
                UNSAFE_style={{ width: '100%' }}
                selectedKey={markMode}
                data-testid="card-mark-mode"
                onSelectionChange={(k) => setMarkMode(String(k) as MarkMode)}
              >
                <SegmentedControlItem id="none">None</SegmentedControlItem>
                <SegmentedControlItem id="muses" isDisabled={markChoices.length === 0}>
                  Muses
                </SegmentedControlItem>
                <SegmentedControlItem id="single" isDisabled={markChoices.length === 0}>
                  Single
                </SegmentedControlItem>
              </SegmentedControl>

              {markMode === 'single' && markChoices.length > 0 && (
                <Picker
                  aria-label="Mark asset"
                  size="S"
                  selectedKey={markAssets[0] ?? markChoices[0].id}
                  onSelectionChange={(k) => k !== null && setMarkAsset(0, String(k))}
                  UNSAFE_style={{ width: '100%' }}
                  data-testid="card-mark-asset-0"
                >
                  {markChoices.map((a) => (
                    <PickerItem key={a.id} id={a.id}>
                      {assetName(a)}
                    </PickerItem>
                  ))}
                </Picker>
              )}

              {markMode === 'muses' && markChoices.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <Picker
                    aria-label="Left mark asset"
                    size="S"
                    selectedKey={markAssets[0] ?? markChoices[0].id}
                    onSelectionChange={(k) => k !== null && setMarkAsset(0, String(k))}
                    UNSAFE_style={{ width: '100%' }}
                    data-testid="card-mark-asset-0"
                  >
                    {markChoices.map((a) => (
                      <PickerItem key={a.id} id={a.id}>
                        {assetName(a)}
                      </PickerItem>
                    ))}
                  </Picker>
                  <Picker
                    aria-label="Right mark asset"
                    size="S"
                    selectedKey={markAssets[1] ?? markAssets[0] ?? markChoices[0].id}
                    onSelectionChange={(k) => k !== null && setMarkAsset(1, String(k))}
                    UNSAFE_style={{ width: '100%' }}
                    data-testid="card-mark-asset-1"
                  >
                    {markChoices.map((a) => (
                      <PickerItem key={a.id} id={a.id}>
                        {assetName(a)}
                      </PickerItem>
                    ))}
                  </Picker>
                </div>
              )}

              {markMode !== 'none' && (
                <DialGroup>
                  <DialScrub
                    label="Mark size"
                    value={markSize}
                    min={48}
                    max={180}
                    step={4}
                    unit="px"
                    testId="dial-card-mark-size"
                    onChange={(size) =>
                      edit((b) => {
                        if (!b.mark) return;
                        b.mark = { ...b.mark, size: Math.round(size) };
                      }, 'markSize')
                    }
                  />
                </DialGroup>
              )}
            </div>

            {/* Colors */}
            <div className="s2-subsection">
              <div className="s2-row">
                <span className="s2-row-label">Background</span>
                <ColorSwatchInput ariaLabel="Background color" value={beat.background} onChange={(v) => edit((b) => (b.background = v), 'bg')} />
              </div>

              <div className="s2-row">
                <span className="s2-row-label">Text color</span>
                <ColorSwatchInput ariaLabel="Text color" value={beat.color} onChange={(v) => edit((b) => (b.color = v), 'color')} />
              </div>
            </div>
          </div>
        </AccordionItemPanel>
      </AccordionItem>

      {/* Inline brand wordmark at the {{wordmark}} token */}
      {showWordmark && (
        <AccordionItem id="wordmark" UNSAFE_className="s2-accordion-item" data-testid="card-wordmark-section">
          <AccordionItemHeader>
            <AccordionItemTitle>Wordmark</AccordionItemTitle>
          </AccordionItemHeader>
          <AccordionItemPanel>
            <div className="s2-section-body">
              <div className="s2-screen-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <MediaSlot
                    testId="card-wordmark-slot"
                    assetId={wordmark?.asset}
                    kinds={[...CARD_WORDMARK_KINDS]}
                    emptyLabel="Choose wordmark image or Lottie"
                    detail={wordmark && !wordmarkAsset ? 'Missing asset · click to replace' : wordmark ? undefined : 'Fills the {{wordmark}} token'}
                    onAssign={(a) => edit((b) => (b.wordmark = { ...(b.wordmark ?? {}), asset: a.id }))}
                  />
                </div>
                {wordmark && (
                  <button
                    type="button"
                    className="s2-icon-btn"
                    aria-label="Remove wordmark"
                    data-testid="card-wordmark-clear"
                    onClick={() => edit((b) => void delete b.wordmark)}
                  >
                    <XIcon size={12} />
                  </button>
                )}
              </div>

              {wordmark && (
                <div className="s2-subsection" data-testid="card-wordmark-fit">
                  <div className="s2-subhead">
                    <span className="s2-subhead-label">Fit to headline</span>
                    <ActionButton
                      isQuiet
                      size="XS"
                      isDisabled={!hasWordmarkTweak}
                      data-testid="card-wordmark-reset"
                      onPress={() =>
                        setWordmark((w) => {
                          delete w.scale;
                          delete w.offsetY;
                        }, 'reset')
                      }
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <RotateCcwIcon size={11} /> Reset
                      </span>
                    </ActionButton>
                  </div>
                  <DialGroup testId="card-wordmark-dials">
                    <DialScrub
                      label="Size"
                      value={wordmarkScalePct}
                      min={50}
                      max={200}
                      step={1}
                      unit="%"
                      testId="dial-card-wordmark-size"
                      onChange={(pct) =>
                        setWordmark((w) => {
                          const next = Math.max(0.5, Math.min(2, Math.round(pct) / 100));
                          if (Math.abs(next - 1) < 0.001) delete w.scale;
                          else w.scale = next;
                        }, 'scale')
                      }
                    />
                    <DialScrub
                      label="Vertical offset"
                      value={wordmarkOffsetPct}
                      min={-50}
                      max={50}
                      step={0.5}
                      unit="%"
                      testId="dial-card-wordmark-offset"
                      onChange={(pct) =>
                        setWordmark((w) => {
                          const next = Math.max(-0.5, Math.min(0.5, Math.round(pct * 10) / 1000));
                          if (Math.abs(next) < 0.0005) delete w.offsetY;
                          else w.offsetY = next;
                        }, 'offsetY')
                      }
                    />
                  </DialGroup>
                </div>
              )}
            </div>
          </AccordionItemPanel>
        </AccordionItem>
      )}

      {/* 2. Closing Video / Background Plate */}
      <AccordionItem id="plate" UNSAFE_className="s2-accordion-item" data-testid="card-plate-section">
        <AccordionItemHeader>
          <AccordionItemTitle>Closing Video</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body">
            <div className="s2-screen-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <MediaSlot
                  testId="card-plate-slot"
                  assetId={beat.plate}
                  kinds={['video', 'image']}
                  emptyLabel="Choose or drop closing video"
                  detail={plate?.placeholder ? 'Placeholder · click or drop video' : plate ? undefined : 'Click to pick from project or drop'}
                  onAssign={(a) => update((d) => void setCardPlate(d, beat.id, a))}
                />
              </div>
              {beat.plate && (
                <button
                  type="button"
                  className="s2-icon-btn"
                  aria-label="Clear closing video"
                  data-testid="card-plate-clear"
                  onClick={() =>
                    edit((b) => {
                      delete b.plate;
                      delete b.plateStyle;
                      delete b.showInlinePlates;
                      delete b.plateTreatment;
                      delete b.plateAspect;
                      delete b.plateCrop;
                      delete b.plateSize;
                      delete b.plateTrimInFrame;
                      delete b.plateLayout;
                      // If 9:16 text is still at the auto-placed closing-video position, restore frame center.
                      const p9 = b.positions?.['9x16'];
                      if (p9 && p9.x === DEFAULT_CARD_PLATE_TEXT_POS['9x16'].x && p9.y === DEFAULT_CARD_PLATE_TEXT_POS['9x16'].y) {
                        delete b.positions?.['9x16'];
                        if (b.positions && Object.keys(b.positions).length === 0) delete b.positions;
                      }
                    })
                  }
                >
                  <XIcon size={12} />
                </button>
              )}
            </div>

            {beat.plate && (
              <div className="s2-subsection" data-testid="card-plate-style-section">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Layout</span>
                </div>
                <SegmentedControl
                  aria-label="Closing plate style"
                  isJustified
                  UNSAFE_className="s2-seg-compact"
                  UNSAFE_style={{ width: '100%' }}
                  selectedKey={plateStyle}
                  data-testid="card-plate-style"
                  onSelectionChange={(k) => {
                    const next = String(k) as CardPlateStyle;
                    edit((b) => {
                      if (next === 'full') delete b.plateStyle;
                      else b.plateStyle = next;
                      // If leaving full-bleed mode while text is still at the default full-plate offset, recenter cleanly.
                      if (next !== 'full' && b.positions) {
                        const posForFmt = b.positions[formatId];
                        const defFull = DEFAULT_CARD_PLATE_TEXT_POS[formatId];
                        if (posForFmt && posForFmt.x === defFull.x && posForFmt.y === defFull.y) {
                          delete b.positions[formatId];
                          if (Object.keys(b.positions).length === 0) delete b.positions;
                        }
                      }
                    });
                  }}
                >
                  <SegmentedControlItem id="full">Full</SegmentedControlItem>
                  <SegmentedControlItem id="bubble">Bubble</SegmentedControlItem>
                  <SegmentedControlItem id="inline">Inline</SegmentedControlItem>
                </SegmentedControl>
              </div>
            )}

            {plateStyle === 'inline' && (
              <div className="s2-row" data-testid="card-show-inline-plates-row">
                <span className="s2-row-label">Show inline pills</span>
                <Switch
                  size="S"
                  aria-label="Show inline pills"
                  isSelected={beat.showInlinePlates !== false}
                  data-testid="toggle-card-show-inline-plates"
                  onChange={(on) =>
                    edit((b) => {
                      if (on) delete b.showInlinePlates;
                      else b.showInlinePlates = false;
                    })
                  }
                />
              </div>
            )}

            {plate?.kind === 'video' && !inlinePlatesHidden && (
              <DialGroup>
                <DialSecondsScrub
                  label="Trim in"
                  frames={beat.plateTrimInFrame ?? 0}
                  fps={fps}
                  maxFrames={maxTrimFrames}
                  testId="dial-card-plate-trim"
                  onChange={(v) => edit((b) => (b.plateTrimInFrame = v), 'plateTrim')}
                />
              </DialGroup>
            )}

            {beat.plate && plateStyle === 'full' && (
              <div className="s2-subsection" data-testid="card-plate-framing">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">{formatLabel} plate framing</span>
                  <div className="s2-subhead-actions">
                    <ActionButton
                      isQuiet
                      size="XS"
                      isDisabled={plateCentered}
                      onPress={() => setPlateFit({ offsetX: 0, offsetY: 0 }, 'center')}
                      data-testid="card-plate-center"
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <CrosshairIcon size={11} /> Center
                      </span>
                    </ActionButton>
                    <ActionButton
                      isQuiet
                      size="XS"
                      isDisabled={!hasPlateFitOverride}
                      onPress={() =>
                        edit((b) => {
                          if (!b.plateLayout) return;
                          delete b.plateLayout[formatId];
                          if (Object.keys(b.plateLayout).length === 0) delete b.plateLayout;
                        })
                      }
                      data-testid="card-plate-reset"
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <RotateCcwIcon size={11} /> Reset
                      </span>
                    </ActionButton>
                  </div>
                </div>

                <div className="s2-row">
                  <span className="s2-row-label">Fit mode</span>
                  <SegmentedControl
                    aria-label="Closing plate fit mode"
                    UNSAFE_className="s2-seg-compact"
                    selectedKey={plateFit.mode}
                    onSelectionChange={(k) => setPlateFit({ mode: String(k) as PlateFit['mode'] }, 'mode')}
                  >
                    <SegmentedControlItem id="contain">Contain</SegmentedControlItem>
                    <SegmentedControlItem id="cover">Cover</SegmentedControlItem>
                  </SegmentedControl>
                </div>

                <DialGroup testId="card-plate-transform-dials">
                  <DialScrub
                    label="Plate X"
                    value={Math.round(plateFit.offsetX)}
                    min={-format.width}
                    max={format.width}
                    step={1}
                    unit="px"
                    testId="dial-card-plate-x"
                    onChange={(offsetX) => setPlateFit({ offsetX: Math.round(offsetX) }, 'x')}
                  />
                  <DialScrub
                    label="Plate Y"
                    value={Math.round(plateFit.offsetY)}
                    min={-format.height}
                    max={format.height}
                    step={1}
                    unit="px"
                    testId="dial-card-plate-y"
                    onChange={(offsetY) => setPlateFit({ offsetY: Math.round(offsetY) }, 'y')}
                  />
                  <DialScrub
                    label="Scale"
                    value={Math.round(plateFit.scale * 100)}
                    min={50}
                    max={350}
                    step={1}
                    unit="%"
                    testId="dial-card-plate-scale"
                    onChange={(pct) => setPlateFit({ scale: pct / 100 }, 'scale')}
                  />
                </DialGroup>
              </div>
            )}

            {beat.plate && plateStyle !== 'full' && !inlinePlatesHidden && (
              <div className="s2-subsection" data-testid="card-plate-crop">
                <div className="s2-subhead">
                  <span className="s2-subhead-label">Pill framing</span>
                  <ActionButton
                    isQuiet
                    size="XS"
                    isDisabled={!hasPillOverride}
                    onPress={() =>
                      edit((b) => {
                        delete b.plateCrop;
                        delete b.plateSize;
                        delete b.plateTreatment;
                        delete b.plateAspect;
                      })
                    }
                    data-testid="card-plate-crop-reset"
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <RotateCcwIcon size={11} /> Reset
                    </span>
                  </ActionButton>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="s2-row-label" style={{ fontSize: 11 }}>
                    Treatment
                  </span>
                  <SegmentedControl
                    aria-label="Inline pill treatment"
                    isJustified
                    UNSAFE_className="s2-seg-compact"
                    UNSAFE_style={{ width: '100%' }}
                    selectedKey={plateTreatment}
                    data-testid="card-plate-treatment"
                    onSelectionChange={(k) => {
                      const next = String(k) as CardPlateTreatment;
                      edit((b) => {
                        if (next === 'borderless') delete b.plateTreatment;
                        else b.plateTreatment = next;
                      });
                    }}
                  >
                    <SegmentedControlItem id="borderless">Clean</SegmentedControlItem>
                    <SegmentedControlItem id="soft">Soft</SegmentedControlItem>
                    <SegmentedControlItem id="framed">Frame</SegmentedControlItem>
                    <SegmentedControlItem id="card">Card</SegmentedControlItem>
                  </SegmentedControl>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="s2-row-label" style={{ fontSize: 11 }}>
                    Shape
                  </span>
                  <SegmentedControl
                    aria-label="Inline pill shape"
                    isJustified
                    UNSAFE_className="s2-seg-compact"
                    UNSAFE_style={{ width: '100%' }}
                    selectedKey={plateAspect}
                    data-testid="card-plate-aspect"
                    onSelectionChange={(k) => {
                      const next = String(k) as CardPlateAspect;
                      edit((b) => {
                        if (next === 'pill') delete b.plateAspect;
                        else b.plateAspect = next;
                      });
                    }}
                  >
                    <SegmentedControlItem id="pill">Pill</SegmentedControlItem>
                    <SegmentedControlItem id="wide">Wide</SegmentedControlItem>
                    <SegmentedControlItem id="square">Square</SegmentedControlItem>
                  </SegmentedControl>
                </div>

                <DialGroup testId="card-plate-crop-dials">
                  <DialScrub
                    label="Zoom"
                    value={Math.round(plateCrop.zoom * 100)}
                    min={80}
                    max={800}
                    step={5}
                    unit="%"
                    testId="dial-card-plate-crop-zoom"
                    onChange={(pct) => setPlateCrop({ zoom: Math.round(pct) / 100 }, 'zoom')}
                  />
                  <DialScrub
                    label="X"
                    value={Math.round(plateCrop.x * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    testId="dial-card-plate-crop-x"
                    onChange={(pct) => setPlateCrop({ x: Math.round(pct) / 100 }, 'x')}
                  />
                  <DialScrub
                    label="Y"
                    value={Math.round(plateCrop.y * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    testId="dial-card-plate-crop-y"
                    onChange={(pct) => setPlateCrop({ y: Math.round(pct) / 100 }, 'y')}
                  />
                  <DialScrub
                    label="Size"
                    value={Math.round((beat.plateSize ?? 1) * 100)}
                    min={60}
                    max={180}
                    step={5}
                    unit="%"
                    testId="dial-card-plate-size"
                    onChange={(pct) =>
                      edit((b) => {
                        const next = Math.round(pct) / 100;
                        if (Math.abs(next - 1) < 0.001) delete b.plateSize;
                        else b.plateSize = next;
                      }, 'plateSize')
                    }
                  />
                </DialGroup>
              </div>
            )}
          </div>
        </AccordionItemPanel>
      </AccordionItem>

      {/* 3. Transform (DialKit) */}
      <AccordionItem id="transform" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>Transform</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body">
            <div className="s2-subhead">
              <span className="s2-subhead-label">{formatId.replace('x', ':')} position</span>
              <ActionButton
                isQuiet
                size="XS"
                isDisabled={!moved}
                data-testid="card-reset-center"
                onPress={() =>
                  edit((b) => {
                    if (!b.positions) return;
                    delete b.positions[formatId];
                    if (Object.keys(b.positions).length === 0) delete b.positions;
                  })
                }
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <CrosshairIcon size={11} /> {beat.plate ? 'Reset' : 'Center'}
                </span>
              </ActionButton>
            </div>

            <DialGroup>
              <DialScrub
                label="X"
                value={Math.round(pos.x)}
                min={0}
                max={format.width}
                step={1}
                unit="px"
                onChange={(x) => setPos({ x, y: pos.y }, 'x')}
              />
              <DialScrub
                label="Y"
                value={Math.round(pos.y)}
                min={0}
                max={format.height}
                step={1}
                unit="px"
                onChange={(y) => setPos({ x: pos.x, y }, 'y')}
              />
            </DialGroup>
          </div>
        </AccordionItemPanel>
      </AccordionItem>

      {/* 4. Transitions */}
      <TransitionControlsS2 beat={beat} />
    </Accordion>
  );
}
