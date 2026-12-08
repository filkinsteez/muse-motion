// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConversationHistory, type ConversationHistoryProps } from './ConversationHistory';
import { figmaDevLines, figmaDevProject } from './dev/figmaConversation';
import { DEFAULT_TITLE, FOOTER_TEXT, PLACEHOLDER_USER_CHAT } from './tokens';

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

function render(overrides: Partial<ConversationHistoryProps> = {}): HTMLElement {
  const props: ConversationHistoryProps = {
    lines: figmaDevLines(),
    frame: 100000,
    fps: 24,
    locale: 'en-US',
    variant: 'agent-agent',
    project: figmaDevProject(),
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabel: true,
    ...overrides,
  };
  act(() => root.render(<ConversationHistory {...props} />));
  return container.querySelector('[data-thread-screen]') as HTMLElement;
}

const rows = (screen: HTMLElement) => Array.from(screen.querySelectorAll<HTMLElement>('[data-thread-row]'));

describe('ConversationHistory', () => {
  it('renders the 393x852 Figma screen with every row, meta, badges, title, and footer when revealed', () => {
    const screen = render();
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(screen.getAttribute('lang')).toBeTruthy();
    expect(rows(screen).map((r) => r.style.visibility)).toEqual(['visible', 'visible', 'visible']);
    expect(screen.textContent).toContain('Nicole’s Muse · 8:40am');
    expect(screen.textContent).toContain('Your Muse · 9:32am');
    expect(screen.querySelectorAll('[data-thread-star-badge]')).toHaveLength(2);
    expect(screen.querySelector('[data-thread-nav]')?.textContent).toBe(DEFAULT_TITLE);
    expect(screen.querySelector('[data-thread-footer]')?.textContent).toContain(FOOTER_TEXT.title);
    expect(screen.querySelectorAll('ol > li')).toHaveLength(2);
    expect(screen.querySelector('[data-thread-placeholder]')).toBeNull();
  });

  it('shows nothing before the first inFrame and only revealed rows mid-conversation', () => {
    const before = render({ frame: -1 });
    expect(rows(before).every((r) => r.style.visibility === 'hidden')).toBe(true);
    expect((before.querySelector('[data-thread-footer]') as HTMLElement).style.visibility).toBe('hidden');
    const mid = render({ frame: 25 });
    expect(rows(mid).map((r) => r.style.visibility)).toEqual(['visible', 'visible', 'hidden']);
  });

  it('renders typing dots instead of the body before a typing line enters', () => {
    const screen = render({ lines: figmaDevLines({ typing: true }), frame: 40 });
    expect(screen.querySelectorAll('[data-thread-typing]')).toHaveLength(1);
  });

  it('labels agent-user threads as placeholders and drops the Muse-to-Muse footer', () => {
    const screen = render({ variant: 'agent-user', title: 'Custom' });
    expect(screen.querySelector('[data-thread-placeholder]')?.textContent).toBe(PLACEHOLDER_USER_CHAT);
    expect(screen.querySelector('[data-thread-footer]')).toBeNull();
    expect(screen.querySelector('[data-thread-nav]')?.textContent).toBe('Custom');
    const unlabeled = render({ variant: 'agent-user', showPlaceholderLabel: false });
    expect(unlabeled.querySelector('[data-thread-placeholder]')).toBeNull();
  });

  it('localizes footer strings via thread:footer:title and thread:footer:body', () => {
    const project = figmaDevProject();
    project.locales['ja-JP'] = {
      text: {},
      timing: {},
      participants: {},
      strings: {
        'thread:footer:title': '会話履歴はここまでです',
        'thread:footer:body': 'Muse同士のやり取りは上からすべて確認できます。',
      },
    };
    const screen = render({ project, locale: 'ja-JP' });
    const footerText = screen.querySelector('[data-thread-footer]')?.textContent ?? '';
    expect(footerText).toContain('会話履歴はここまでです');
    expect(footerText).toContain('Muse同士のやり取りは上からすべて確認できます。');
  });
});
