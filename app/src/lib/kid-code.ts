/** Same rule as the server: 4 to 6 digits. */
export const isPin = (pin: string) => /^[0-9]{4,6}$/.test(pin);

/** Show 8-character codes (children's sign-in codes, parents' invite codes) as ABCD-EFGH. */
export const formatKidCode = (code: string) => code.replace(/^(.{4})(.+)$/, '$1-$2');

/** The code without the dash or spaces, in capitals: what the server compares. */
export const plainCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

/**
 * What a code box shows while someone types or pastes: capitals, at most 8 characters,
 * and the dash added by itself after the 4th ("abcd ef" -> "ABCD-EF").
 */
export const codeInput = (text: string) => formatKidCode(plainCode(text));

/**
 * The link inside a child's QR code. The iPhone Camera app opens it in nBOT, on the
 * kids' sign-in screen with the code filled in; the child still types the family PIN
 * and a parent still approves. The scheme is "scheme" in app.json.
 */
export const kidSignInLink = (code: string) => `familyagent://kid-sign-in?code=${plainCode(code)}`;
