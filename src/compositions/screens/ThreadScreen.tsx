import { useMemo } from 'react';
import type { Frame, PhoneBeat, ScreenState } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { localizedString, resolveLines } from '../../engine/timeline';
import { ConversationHistory } from '../thread/ConversationHistory';
import { MuseChat } from '../thread/museChat/MuseChat';
import { LogicalScreen } from './LogicalScreen';
import { PlaceholderCard } from './PlaceholderScreen';
import { threadFrame } from './screenState';

const OPEN_ENDED = 100000;

export function ThreadScreen({
  beat,
  index,
  state,
  clock,
  width,
  owner,
}: {
  beat: PhoneBeat;
  index: number;
  state: Extract<ScreenState, { kind: 'thread' }>;
  clock: Frame;
  width: number;
  owner?: string;
}) {
  const { project, locale, fps, assetUrl, showPlaceholderLabels } = useFrameContext();
  const conversation = project.conversations.find((c) => c.id === state.conversation);
  const lines = useMemo(
    () => (conversation ? resolveLines(project, conversation.id, locale, 0, OPEN_ENDED) : []),
    [project, conversation, locale],
  );
  const effectiveOwner = owner ?? beat.owner;

  if (!conversation) return <PlaceholderCard title="Missing conversation" body={state.conversation} width={width} />;

  const title = localizedString(project, locale, `thread:${beat.id}:${index}:title`, state.title ?? '') || undefined;

  if (state.template === 'museChat') {
    return (
      <LogicalScreen width={width}>
        <MuseChat
          lines={lines}
          frame={threadFrame(state, clock)}
          fps={fps}
          locale={locale}
          project={project}
          assetUrl={assetUrl}
          name={title}
          owner={effectiveOwner}
          conversationParticipants={conversation.participants}
          typeSeconds={state.typeSeconds}
          sendPauseSeconds={state.sendPauseSeconds}
          typeVariation={state.typeVariation}
          typeSeed={state.typeSeed}
          showKeyboard={state.showKeyboard ?? false}
          showChatAvatars={state.showChatAvatars}
          showEyebrow={state.showEyebrow}
          showEyebrowAvatar={state.showEyebrowAvatar}
        />
      </LogicalScreen>
    );
  }

  return (
    <LogicalScreen width={width}>
      <ConversationHistory
        lines={lines}
        frame={threadFrame(state, clock)}
        fps={fps}
        locale={locale}
        variant={conversation.variant}
        title={title}
        owner={effectiveOwner}
        project={project}
        assetUrl={assetUrl}
        showPlaceholderLabel={showPlaceholderLabels}
      />
    </LogicalScreen>
  );
}
