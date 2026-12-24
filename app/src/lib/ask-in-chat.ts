import { router } from 'expo-router';

/**
 * Questions from inside the app (Today's ask bar, helper tiles, the planner) are handed to
 * Chat here and sent straight away. A question in a link from outside the app
 * (familyagent:///chat?ask=…, e.g. a web page, message or Siri) only fills in the message box,
 * so no other app or site can send a message on someone's behalf.
 */
let pending: { id: string; question: string; spoken: boolean } | null = null;

export function askInChat(question: string, spoken = false) {
  const id = `${Date.now()}`;
  pending = { id, question, spoken };
  router.navigate({ pathname: '/chat', params: { asked: id } });
}

/** The question handed over with this id, once. */
export function takeQuestion(id: string) {
  if (pending?.id !== id) return null;
  const question = pending;
  pending = null;
  return question;
}
