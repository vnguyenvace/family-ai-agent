// Pick a language the speech recognizer actually supports. The phone's locale can be a
// language/region pair Apple's recognizer doesn't offer (e.g. English with region Vietnam,
// "en-VN"), so fall back to the same language in another region, then to US English.

const PREFERRED_REGIONS: Record<string, string[]> = {
  en: ['en-US', 'en-GB', 'en-AU'],
};

const normalize = (tag: string) => tag.replace(/_/g, '-').split('-u-')[0].toLowerCase();

export function pickSpeechLocale(wanted: string, supported: string[]): string {
  if (!supported.length) return wanted || 'en-US';
  const byKey = new Map(supported.map((s) => [normalize(s), s]));
  const want = normalize(wanted || 'en-US');

  const exact = byKey.get(want);
  if (exact) return exact;

  const lang = want.split('-')[0];
  for (const preferred of PREFERRED_REGIONS[lang] ?? []) {
    const hit = byKey.get(normalize(preferred));
    if (hit) return hit;
  }
  const sameLanguage = supported.find((s) => normalize(s).split('-')[0] === lang);
  if (sameLanguage) return sameLanguage;

  return byKey.get('en-us') ?? supported[0];
}
