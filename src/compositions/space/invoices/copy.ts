import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

// Every visible string in the Figma frames, localizable as `space:<beatId>:<key>`. Client names and amounts are
// copy too, so a project can swap them.
export const INVOICES_COPY = {
  title: 'December invoices',
  memberA: 'L',
  memberB: 'M',
  sharedWith: 'Shared with Marcus',
  musesConnected: 'Muses connected',
  remindersCount: '2',
  remindersReady: 'Reminders ready',
  approve: 'Approve',
  remindersSent: '2 reminders sent',
  justNow: 'Just now',
  collectionsTitle: 'Collections',
  collectedPercent: '64%',
  collectedLabel: 'Collected',
  collectedAmount: '$6,420',
  goal: 'of $10,000 goal',
  outstandingLabel: 'Outstanding',
  outstandingAmount: '$3,880',
  invoicesTitle: 'Invoices',
  client1: 'Harbor Café',
  amount1: '$1,240',
  status1Before: 'Overdue 12 days',
  status1After: 'Reminder sent',
  client2: 'Willow & Co.',
  amount2: '$860',
  status2Before: 'Paid Dec 2',
  status2After: 'Paid · no follow-up',
  meta2After: 'Dec 2',
  client3: 'Northside Market',
  amount3: '$2,100',
  status3: 'Due Dec 10',
  client4: 'Fern Studio',
  amount4: '$540',
  status4Before: 'Overdue 5 days',
  status4After: 'Reminder sent',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Jollybot',
} as const;

export type InvoicesCopyKey = keyof typeof INVOICES_COPY;
export type InvoicesCopy = Record<InvoicesCopyKey, string>;

export function invoicesCopy(project: Project, locale: Locale, beatId: string | undefined): InvoicesCopy {
  const out = {} as InvoicesCopy;
  for (const key of Object.keys(INVOICES_COPY) as InvoicesCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, INVOICES_COPY[key]);
  }
  return out;
}
