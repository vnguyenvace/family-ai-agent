// The "family helpers": one-tap starts for common family jobs. Each one opens Chat
// with a ready-made request (or the camera, for a notice), using what nBOT can already do.
// Pure data (no React Native imports).

export type Helper = {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
  /** Sent to the assistant straight away. */
  ask?: string;
  /** Opens the photo picker; this text goes in the message box to send with the photo. */
  photo?: string;
  /** Opens the Tutor screen (a tutor chat). */
  tutor?: boolean;
};

const PARENT: Helper[] = [
  {
    id: 'snap',
    emoji: '📸',
    title: 'Snap a notice',
    subtitle: 'School letter to calendar',
    photo: 'Add the dates from this notice to our calendar.',
  },
  {
    id: 'plan',
    emoji: '✨',
    title: 'Plan my day',
    subtitle: 'Fit to-dos into free time',
    ask: "Plan my day for today: look at the family calendar, my to-dos and the children's homework, find the free gaps, and suggest a time for each one. Propose them as calendar events for me to confirm.",
  },
  {
    id: 'dinner',
    emoji: '🍝',
    title: "What's for dinner?",
    subtitle: 'Meals and shopping list',
    ask: 'Suggest dinners for the next three days that fit our schedule, with quick ones on busy evenings. Once I pick, put them on the meal plan and add anything I need to buy as to-dos.',
  },
  {
    id: 'party',
    emoji: '🎂',
    title: 'Plan a party',
    subtitle: 'Date, invites, shopping',
    ask: "Help me plan a party. First ask me who it's for, the date and roughly how many guests. Then suggest a simple plan and propose the event plus to-dos for invitations and shopping.",
  },
  {
    id: 'explain',
    emoji: '🎓',
    title: 'Help me explain',
    subtitle: "Homework you're helping with",
    tutor: true,
  },
  {
    id: 'school',
    emoji: '✉️',
    title: 'Write to school',
    subtitle: 'Absence notes and emails',
    ask: "Help me write a short note to my child's school. Ask me which child and what it's about (an absence, a late pick-up or a question for the teacher), then draft it for me to copy.",
  },
  {
    id: 'week',
    emoji: '📅',
    title: 'My week',
    subtitle: 'Clashes and things to prepare',
    ask: "What's on this week? Point out anything that clashes or needs preparing.",
  },
];

const CHILD: Helper[] = [
  {
    id: 'homework',
    emoji: '📚',
    title: 'Homework help',
    subtitle: 'Your tutor, step by step',
    tutor: true,
  },
  {
    id: 'snap',
    emoji: '📸',
    title: 'Snap my homework',
    subtitle: 'Add it to my list',
    photo: 'Add this homework to my list.',
  },
  {
    id: 'plan',
    emoji: '✨',
    title: 'Plan my homework',
    subtitle: 'Times that fit my day',
    ask: 'Help me plan today: look at my events and homework and suggest times for my homework before bedtime. Propose them as events for a parent to approve.',
  },
  {
    id: 'playdate',
    emoji: '🧸',
    title: 'Ask for a playdate',
    subtitle: 'A parent says yes',
    ask: "I'd like a playdate. Ask me who with, which day and where, then add it so a parent can say yes.",
  },
  {
    id: 'week',
    emoji: '📅',
    title: 'My week',
    subtitle: "What's coming up",
    ask: "What's on for me this week?",
  },
];

// For family helpers (housekeeper, nanny): their own day, and requests a parent approves.
const HELPER: Helper[] = [
  {
    id: 'my-day',
    emoji: '📋',
    title: 'My day',
    subtitle: "What's on for me",
    ask: 'What do I have today and tomorrow?',
  },
  {
    id: 'ask-todo',
    emoji: '📝',
    title: 'Ask for a to-do',
    subtitle: 'A parent OKs it',
    ask: "I'd like to add a to-do for myself. Ask me what it is and when it's due, then send it to a parent to OK.",
  },
  {
    id: 'ask-event',
    emoji: '📅',
    title: 'Ask for an event',
    subtitle: 'A parent approves it',
    ask: "I'd like to add an event. Ask me what it is, when, and who it's for (me or one of the children), then send it to a parent to approve.",
  },
  {
    id: 'snap-card',
    emoji: '📸',
    title: 'Snap a card or note',
    subtitle: 'Appointment to calendar',
    photo: 'Add this to the calendar for a parent to approve.',
  },
];

/** One-tap starts for this person's role. */
export const helpersFor = (role: string | undefined): Helper[] =>
  role === 'parent' ? PARENT : role === 'child' ? CHILD : role === 'helper' ? HELPER : [];
