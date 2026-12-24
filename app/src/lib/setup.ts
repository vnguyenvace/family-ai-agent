// The setup checklist on Today: a new parent's first few steps, worked out from what is
// already in the family's data (so it is the same on every phone). Pure, for Deno tests.

export type SetupFacts = {
  /** Everyone in the family, invited or joined, including the parent looking. */
  members: number;
  /** Has this parent sent nBOT a photo or file? */
  snapped: boolean;
  /** Is a phone keeping the family calendars up to date? */
  calendar: boolean;
  /** Has this parent asked nBOT anything? */
  asked: boolean;
};

export type SetupStepId = 'family' | 'snap' | 'calendar' | 'ask';
export type SetupStep = { id: SetupStepId; emoji: string; title: string; hint: string; done: boolean };

export function setupSteps(f: SetupFacts): SetupStep[] {
  return [
    { id: 'family', emoji: '👨‍👩‍👧', title: 'Add your family', hint: 'Your partner, the children, a helper', done: f.members > 1 },
    { id: 'snap', emoji: '📸', title: 'Snap a school notice', hint: 'nBOT adds the dates for you', done: f.snapped },
    { id: 'calendar', emoji: '🗓️', title: 'Connect your calendar', hint: 'Events appear in the iPhone Calendar', done: f.calendar },
    { id: 'ask', emoji: '💬', title: 'Ask nBOT something', hint: '“What’s on this week?”', done: f.asked },
  ];
}

/** Shown until every step is done, or the parent hides it. */
export const showSetup = (steps: SetupStep[], hidden: boolean) => !hidden && steps.some((s) => !s.done);

/** A message the person sent with a photo or file starts like this in the chat history. */
export const isAttachment = (text: string | undefined) => /^(📷|📎)/u.test(text ?? '');
