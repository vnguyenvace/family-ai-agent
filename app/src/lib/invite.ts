// Invites for parents and helpers: a link to a small web page that shows the code,
// links to the App Store, and opens nBOT with the code filled in.
// Pure (no React Native imports) so it can be tested with Deno.

// Same rules as kid-code.ts (kept here so this file has no imports and runs under Deno).
const plainCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const formatCode = (code: string) => code.replace(/^(.{4})(.+)$/, '$1-$2');

export const APP_STORE_URL = 'https://apps.apple.com/app/id6840402481';
const JOIN_PAGE = 'https://vnguyenvace.github.io/family-ai-agent/join.html';

/** Where a pending invite code waits on this phone between opening the link and joining. */
export const PENDING_INVITE_KEY = 'nbot.invite.code';

/** The web page for an invite: works whether or not nBOT is installed. */
export const inviteLink = (code: string) => `${JOIN_PAGE}?code=${plainCode(code)}`;

/** The ready-written message for the share sheet. */
export function inviteMessage(nickname: string, code: string, role: string): string {
  const who = role === 'helper' ? 'to help with our family to-dos' : 'to join our family';
  return [
    `Hi ${nickname}! I've invited you to nBOT ${who}.`,
    '',
    `Tap to get started: ${inviteLink(code)}`,
    '',
    `Or install nBOT from the App Store (${APP_STORE_URL}), create an account with your email, and enter invite code ${formatCode(plainCode(code))}.`,
  ].join('\n');
}
