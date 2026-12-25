// When to ask for an App Store rating: after a happy moment, not too soon and not too often.
// iOS also limits the prompt to three times a year and may not show it at all.
// Pure, for Deno tests.

/** Confirmed changes in Chat before the first ask: by then nBOT has been useful a few times. */
export const CONFIRMS_BEFORE_ASKING = 3;
const DAYS_BETWEEN_ASKS = 120;

export function shouldAskForRating(confirms: number, lastAskedAt: number | null, now: number): boolean {
  if (confirms < CONFIRMS_BEFORE_ASKING) return false;
  return lastAskedAt === null || now - lastAskedAt >= DAYS_BETWEEN_ASKS * 86_400_000;
}
