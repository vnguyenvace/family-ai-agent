// Names for speech-recognition locales. Hermes (React Native's JS engine) has no
// Intl.DisplayNames, so list the languages and regions Apple's recognizer offers.
// Pure, so it can be tested with Deno.

const LANGUAGES: Record<string, string> = {
  ar: 'Arabic', ca: 'Catalan', cs: 'Czech', da: 'Danish', de: 'German', el: 'Greek', en: 'English',
  es: 'Spanish', fi: 'Finnish', fr: 'French', he: 'Hebrew', hi: 'Hindi', hr: 'Croatian', hu: 'Hungarian',
  id: 'Indonesian', it: 'Italian', ja: 'Japanese', ko: 'Korean', ms: 'Malay', nb: 'Norwegian', no: 'Norwegian',
  nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sk: 'Slovak', sv: 'Swedish',
  th: 'Thai', tr: 'Turkish', uk: 'Ukrainian', vi: 'Vietnamese', wuu: 'Shanghainese', yue: 'Cantonese',
  zh: 'Chinese', fil: 'Filipino', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati',
  kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu', fa: 'Persian', sl: 'Slovenian', sr: 'Serbian',
  bg: 'Bulgarian', lt: 'Lithuanian', lv: 'Latvian', et: 'Estonian', is: 'Icelandic', ga: 'Irish', cy: 'Welsh',
};

const REGIONS: Record<string, string> = {
  AE: 'UAE', AR: 'Argentina', AT: 'Austria', AU: 'Australia', BE: 'Belgium', BR: 'Brazil', CA: 'Canada',
  CH: 'Switzerland', CL: 'Chile', CN: 'China', CO: 'Colombia', CZ: 'Czechia', DE: 'Germany', DK: 'Denmark',
  ES: 'Spain', FI: 'Finland', FR: 'France', GB: 'UK', GR: 'Greece', HK: 'Hong Kong', HR: 'Croatia',
  HU: 'Hungary', ID: 'Indonesia', IE: 'Ireland', IL: 'Israel', IN: 'India', IT: 'Italy', JP: 'Japan',
  KR: 'South Korea', MO: 'Macao', MX: 'Mexico', MY: 'Malaysia', NL: 'Netherlands', NO: 'Norway',
  NZ: 'New Zealand', PH: 'Philippines', PL: 'Poland', PT: 'Portugal', RO: 'Romania', RU: 'Russia',
  SA: 'Saudi Arabia', SE: 'Sweden', SG: 'Singapore', SK: 'Slovakia', TH: 'Thailand', TR: 'Türkiye',
  TW: 'Taiwan', UA: 'Ukraine', US: 'US', VN: 'Vietnam', ZA: 'South Africa', LU: 'Luxembourg',
  KW: 'Kuwait', QA: 'Qatar', EG: 'Egypt', PE: 'Peru', UY: 'Uruguay', VE: 'Venezuela', EC: 'Ecuador',
  CR: 'Costa Rica', DO: 'Dominican Republic', GT: 'Guatemala', PR: 'Puerto Rico', PA: 'Panama',
};

/** "en-AU" → "English (Australia)"; unknown parts fall back to the code. */
export function localeName(locale: string): string {
  const parts = locale.replace(/_/g, '-').split('-');
  const lang = LANGUAGES[parts[0].toLowerCase()] ?? parts[0];
  // Skip script subtags like "Hans" in zh-Hans-CN; the region is the 2-letter upper-case part.
  const region = parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
  if (!region) return lang;
  return `${lang} (${REGIONS[region] || region})`;
}
