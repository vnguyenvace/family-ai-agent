/** Quick prompts for the assistant: on Today's ask bar and in an empty chat. */
export const suggestionsFor = (role: string | undefined) =>
  role === 'child'
    ? ['What have I got tomorrow?', 'Help me with my homework', 'Can I add a playdate?']
    : role === 'helper'
    ? ['What do I have today?', 'Ask for a to-do', 'Ask for an event']
    : ["What's on today?", 'Any clashes this week?', 'Add an event'];
