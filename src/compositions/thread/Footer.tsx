import { screenText } from '../../engine/videoCopy';
import type { CSSProperties, JSX } from 'react';
import type { Locale, Project } from '../../engine/schema';
import { localizedString } from '../../engine/timeline';
import { localeTextStyle } from '../../styles/text';
import { COLORS, FOOTER, FOOTER_TEXT, FOOTNOTE_BASELINE_SHIFT, TYPE } from './tokens';

export function Footer(props: { opacity: number; locale: Locale; project: Project }): JSX.Element {
  const title = localizedString(props.project, props.locale, 'thread:footer:title', screenText(props.locale, FOOTER_TEXT.title));
  const body = localizedString(props.project, props.locale, 'thread:footer:body', screenText(props.locale, FOOTER_TEXT.body));
  const text: CSSProperties = {
    position: 'relative',
    top: FOOTNOTE_BASELINE_SHIFT,
    margin: 0,
    ...localeTextStyle(props.locale),
  };
  return (
    <div
      data-thread-footer=""
      style={{
        width: '100%',
        boxSizing: 'border-box',
        flexShrink: 0,
        borderTop: `1px solid ${COLORS.divider}`,
        padding: `${FOOTER.paddingTop}px ${FOOTER.paddingX}px 0`,
        display: 'flex',
        flexDirection: 'column',
        gap: FOOTER.gap,
        textAlign: 'center',
        wordBreak: 'break-word',
        visibility: props.opacity > 0 ? 'visible' : 'hidden',
        opacity: props.opacity < 1 ? props.opacity : undefined,
      }}
    >
      <p style={{ ...text, ...TYPE.footnoteEmphasized, color: COLORS.textPrimary }}>{title}</p>
      <p style={{ ...text, ...TYPE.footnote, color: COLORS.textSecondary }}>{body}</p>
    </div>
  );
}
