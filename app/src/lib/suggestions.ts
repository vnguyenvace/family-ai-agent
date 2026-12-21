/** Quick prompts for the assistant: on Today's ask bar and in an empty chat. */
export const suggestionsFor = (role: string | undefined) =>
  role === 'child'
    ? ['What have I got tomorrow?', 'Help me with my homework', 'Can I add a playdate?']
    : ["What's on today?", 'Any clashes this week?', 'Add an event'];
