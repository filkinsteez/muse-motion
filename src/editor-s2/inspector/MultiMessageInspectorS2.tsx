import { ActionButton } from '@react-spectrum/s2';
import { ArrowLeftIcon, ListIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { getFormat } from '../../engine/formats';
import type { Beat, Conversation, Line, Project } from '../../engine/schema';
import { resolvedBeat, select, toggleLineSelection, update } from '../../editor/actions';
import { beatName } from '../../editor/model/beats';
import { moveLines, resetLinePositions } from '../../editor/model/edit';
import { seekToLine } from '../../editor/navigation';
import { computeGroupMoveUpdates, resolveSelectedBubbleStarts } from '../../editor/stage/multiSelect';
import { getState, useEditor, useProject } from '../../editor/store';
import { SPEAKER_COLORS } from '../../editor/theme';
import { DialGroup, DialScrub } from '../components/DialScrub';

function speakerColor(project: Project, id: string): string {
  return SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === id)) % SPEAKER_COLORS.length];
}

/**
 * Focused Spectrum 2 inspector when 2+ bubbles/cues are selected.
 * Shares the exact same shell width, header height, and stable scrollbar gutter as MessageInspectorS2
 * so switching between 1 and N bubbles produces zero layout shift.
 */
export function MultiMessageInspectorS2({
  beat,
  conversation,
  lines,
  onBack,
  onAllLines,
}: {
  beat: Beat;
  conversation: Conversation;
  lines: Line[];
  onBack: () => void;
  onAllLines: () => void;
}) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const bubbleBoxes = useEditor((s) => s.bubbleBoxes);

  const isScene = beat.type === 'scene';
  const format = getFormat(formatId);
  const lineIds = lines.map((l) => l.id);
  const anyPinned = isScene && lines.some((l) => !!l.positions?.[formatId]);

  const starts = isScene
    ? resolveSelectedBubbleStarts(project, beat.id, conversation.id, formatId, lineIds, bubbleBoxes)
    : [];

  // Fallback positions if bubbleBoxes haven't measured yet so the dials always stay responsive.
  const positioned = isScene
    ? lines.map((l) => {
        const hit = starts.find((s) => s.lineId === l.id);
        if (hit) return { lineId: l.id, x: hit.x, y: hit.y };
        const pinned = l.positions?.[formatId];
        return {
          lineId: l.id,
          x: Math.round(pinned?.x ?? format.width * 0.2),
          y: Math.round(pinned?.y ?? format.height * 0.25),
        };
      })
    : [];

  const groupX = positioned.length > 0 ? Math.min(...positioned.map((p) => p.x)) : 0;
  const groupY = positioned.length > 0 ? Math.min(...positioned.map((p) => p.y)) : 0;

  const ensureVisibleFrame = () => {
    const s = getState();
    const idSet = new Set(lineIds);
    const beatBoxes = s.bubbleBoxes.filter((b) => b.beatId === beat.id && idSet.has(b.lineId));
    const anyLive = beatBoxes.some((b) => s.frame >= b.visibleFrom && s.frame < b.visibleTo);
    if (!anyLive && lines[0]) {
      const rb = resolvedBeat(project, beat.id);
      if (rb) seekToLine(conversation.id, lines[0].id, true);
    }
  };

  const shiftGroup = (axis: 'x' | 'y', nextValue: number) => {
    const delta = Math.round(nextValue) - (axis === 'x' ? groupX : groupY);
    if (delta === 0) return;
    ensureVisibleFrame();
    const updates = computeGroupMoveUpdates(positioned, axis === 'x' ? delta : 0, axis === 'y' ? delta : 0);
    update((d) => moveLines(d, conversation.id, formatId, updates), {
      key: `multi-pos:${beat.id}:${formatId}:${axis}`,
    });
  };

  return (
    <div className="s2-inspector" data-testid="multi-message-inspector">
      <div className="s2-sub-header">
        <button type="button" className="s2-back-btn" onClick={onBack} data-testid="inspector-back">
          <ArrowLeftIcon size={13} />
          <span className="s2-back-label">{beatName(beat)}</span>
        </button>
        <ActionButton isQuiet size="XS" onPress={onAllLines} data-testid="open-all-lines">
          <span className="s2-btn-inner" style={{ gap: 4 }}>
            <ListIcon size={11} /> All lines
          </span>
        </ActionButton>
      </div>

      <div className="s2-scroll">
        {isScene && (
          <div className="s2-focus-section" data-testid="multi-position-section">
            <div className="s2-subhead">
              <span className="s2-subhead-label s2-tabular" data-testid="multi-selection-count">
                {lines.length} bubbles selected
              </span>
              <ActionButton
                isQuiet
                size="XS"
                isDisabled={!anyPinned}
                data-testid="multi-reset-positions"
                onPress={() => {
                  ensureVisibleFrame();
                  update((d) => resetLinePositions(d, conversation.id, formatId, lineIds));
                }}
              >
                <span className="s2-btn-inner" style={{ gap: 3 }}>
                  <RotateCcwIcon size={11} /> Reset positions
                </span>
              </ActionButton>
            </div>

            <DialGroup testId="multi-position-dials">
              <DialScrub
                label="Group X"
                value={groupX}
                min={0}
                max={format.width}
                step={1}
                unit="px"
                testId="dial-multi-x"
                onChange={(x) => shiftGroup('x', x)}
              />
              <DialScrub
                label="Group Y"
                value={groupY}
                min={0}
                max={format.height}
                step={1}
                unit="px"
                testId="dial-multi-y"
                onChange={(y) => shiftGroup('y', y)}
              />
            </DialGroup>

            <div className="s2-multi-hint">Drag on stage or use Arrow keys (1 px · Shift 10 px)</div>
          </div>
        )}

        <div className="s2-focus-section" data-testid="multi-selected-list-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label s2-tabular">
              {isScene ? 'Selected' : `${lines.length} messages selected`}
            </span>
            <ActionButton isQuiet size="XS" onPress={onBack} data-testid="multi-clear-selection">
              Clear
            </ActionButton>
          </div>

          <div className="s2-multi-list" data-testid="multi-selected-list">
            {lines.map((line) => {
              const speaker = project.participants.find((p) => p.id === line.speaker);
              const pinned = isScene ? line.positions?.[formatId] : undefined;
              return (
                <div key={line.id} className="s2-multi-row" data-testid={`multi-item-${line.id}`}>
                  <button
                    type="button"
                    className="s2-multi-row-main"
                    onClick={() => {
                      select({
                        beatId: beat.id,
                        conversationId: conversation.id,
                        lineId: line.id,
                        punchIn: undefined,
                        entrance: undefined,
                      });
                      seekToLine(conversation.id, line.id, true);
                    }}
                  >
                    <span className="s2-speaker-dot" style={{ background: speakerColor(project, line.speaker) }} aria-hidden />
                    <span className="s2-multi-row-text">
                      <span className="s2-multi-speaker">{speaker?.displayName ?? line.speaker}</span>
                      <span className="s2-multi-preview">{line.text || 'Empty message'}</span>
                    </span>
                    {pinned && (
                      <span className="s2-multi-coords">
                        {Math.round(pinned.x)}, {Math.round(pinned.y)}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="s2-icon-btn"
                    aria-label={`Remove ${speaker?.displayName ?? line.speaker} from selection`}
                    data-testid={`multi-remove-${line.id}`}
                    onClick={() => toggleLineSelection(beat.id, line.id, conversation.id)}
                  >
                    <XIcon size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
