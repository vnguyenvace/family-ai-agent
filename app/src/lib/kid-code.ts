/** Same rule as the server: 4 to 6 digits. */
export const isPin = (pin: string) => /^[0-9]{4,6}$/.test(pin);

/** Show family codes as ABCD-EFGH; the server ignores the dash and case. */
export const formatFamilyCode = (code: string) => code.replace(/^(.{4})(.+)$/, '$1-$2');
