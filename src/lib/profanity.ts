import { CensorIntensity, CensorMarker, CensorSettings, LyricLine } from '../types';

export interface ProfanityEntry {
  word: string;
  severity: 'mild' | 'moderate' | 'severe';
  language: string;
}

export const PROFANITY_LEXICON: ProfanityEntry[] = [
  // English - Mild
  { word: 'damn', severity: 'mild', language: 'en' },
  { word: 'dammit', severity: 'mild', language: 'en' },
  { word: 'hell', severity: 'mild', language: 'en' },
  { word: 'crap', severity: 'mild', language: 'en' },
  { word: 'ass', severity: 'mild', language: 'en' },
  { word: 'asses', severity: 'mild', language: 'en' },
  { word: 'arse', severity: 'mild', language: 'en' },
  { word: 'piss', severity: 'mild', language: 'en' },
  { word: 'pissed', severity: 'mild', language: 'en' },
  { word: 'suck', severity: 'mild', language: 'en' },
  { word: 'sucks', severity: 'mild', language: 'en' },

  // English - Moderate
  { word: 'shit', severity: 'moderate', language: 'en' },
  { word: 'shitty', severity: 'moderate', language: 'en' },
  { word: 'bullshit', severity: 'moderate', language: 'en' },
  { word: 'bitch', severity: 'moderate', language: 'en' },
  { word: 'bitches', severity: 'moderate', language: 'en' },
  { word: 'bitching', severity: 'moderate', language: 'en' },
  { word: 'bastard', severity: 'moderate', language: 'en' },
  { word: 'asshole', severity: 'moderate', language: 'en' },
  { word: 'assholes', severity: 'moderate', language: 'en' },
  { word: 'dick', severity: 'moderate', language: 'en' },
  { word: 'dicks', severity: 'moderate', language: 'en' },
  { word: 'cock', severity: 'moderate', language: 'en' },
  { word: 'pussy', severity: 'moderate', language: 'en' },
  { word: 'whore', severity: 'moderate', language: 'en' },
  { word: 'slut', severity: 'moderate', language: 'en' },
  { word: 'hoe', severity: 'moderate', language: 'en' },
  { word: 'hoes', severity: 'moderate', language: 'en' },
  { word: 'prick', severity: 'moderate', language: 'en' },
  { word: 'twat', severity: 'moderate', language: 'en' },
  { word: 'wanker', severity: 'moderate', language: 'en' },
  { word: 'bloody', severity: 'moderate', language: 'en' },

  // English - Severe
  { word: 'fuck', severity: 'severe', language: 'en' },
  { word: 'fucking', severity: 'severe', language: 'en' },
  { word: 'fucked', severity: 'severe', language: 'en' },
  { word: 'fucker', severity: 'severe', language: 'en' },
  { word: 'fuckers', severity: 'severe', language: 'en' },
  { word: 'fucks', severity: 'severe', language: 'en' },
  { word: 'motherfucker', severity: 'severe', language: 'en' },
  { word: 'motherfucking', severity: 'severe', language: 'en' },
  { word: 'motherfuckers', severity: 'severe', language: 'en' },
  { word: 'mfer', severity: 'severe', language: 'en' },
  { word: 'stfu', severity: 'severe', language: 'en' },
  { word: 'cunt', severity: 'severe', language: 'en' },
  { word: 'cunts', severity: 'severe', language: 'en' },

  // Spanish
  { word: 'mierda', severity: 'moderate', language: 'es' },
  { word: 'puta', severity: 'severe', language: 'es' },
  { word: 'puto', severity: 'severe', language: 'es' },
  { word: 'cabron', severity: 'moderate', language: 'es' },
  { word: 'cabrón', severity: 'moderate', language: 'es' },
  { word: 'pendejo', severity: 'moderate', language: 'es' },
  { word: 'joder', severity: 'moderate', language: 'es' },
  { word: 'coño', severity: 'severe', language: 'es' },
  { word: 'chinga', severity: 'severe', language: 'es' },
  { word: 'chingar', severity: 'severe', language: 'es' },
  { word: 'carajo', severity: 'mild', language: 'es' },
  { word: 'verga', severity: 'severe', language: 'es' },

  // French
  { word: 'merde', severity: 'moderate', language: 'fr' },
  { word: 'putain', severity: 'severe', language: 'fr' },
  { word: 'salope', severity: 'severe', language: 'fr' },
  { word: 'connard', severity: 'moderate', language: 'fr' },
  { word: 'enculé', severity: 'severe', language: 'fr' },
  { word: 'bordel', severity: 'mild', language: 'fr' },

  // German
  { word: 'scheiße', severity: 'moderate', language: 'de' },
  { word: 'scheisse', severity: 'moderate', language: 'de' },
  { word: 'arschloch', severity: 'moderate', language: 'de' },
  { word: 'fick', severity: 'severe', language: 'de' },
  { word: 'ficken', severity: 'severe', language: 'de' },
  { word: 'hurensohn', severity: 'severe', language: 'de' },

  // Portuguese
  { word: 'porra', severity: 'moderate', language: 'pt' },
  { word: 'merda', severity: 'moderate', language: 'pt' },
  { word: 'caralho', severity: 'severe', language: 'pt' },
  { word: 'puta', severity: 'severe', language: 'pt' },
  { word: 'foda', severity: 'severe', language: 'pt' },
];

// False-positive guard: common safe words that contain profanity substrings
export const SAFE_WORDS = new Set([
  'class', 'classic', 'classical', 'pass', 'passed', 'passing', 'passenger',
  'bass', 'glass', 'glasses', 'grass', 'mass', 'massive', 'brass',
  'assassin', 'assistant', 'assist', 'assume', 'assumed', 'assumption',
  'hello', 'shell', 'shells', 'shelter', 'shelf', 'michelle',
  'scrap', 'scrape', 'scraped', 'scraper',
  'therapist', 'therapy', 'document', 'documented', 'analysis', 'scunthorpe',
  'dickens', 'cockatoo', 'peacock', 'cocktail', 'hancock', 'hitchcock',
  'push', 'pushing', 'pushover', 'shoe', 'shoes', 'shoelace',
  'hoedown', 'sucker', 'buttercup', 'button', 'cottage',
]);

const INTENSITY_SEVERITIES: Record<CensorIntensity, Array<'mild' | 'moderate' | 'severe'>> = {
  mild: ['severe'],
  moderate: ['moderate', 'severe'],
  strict: ['mild', 'moderate', 'severe'],
};

export function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[^a-zA-ZÀ-ÿ0-9']+|[^a-zA-ZÀ-ÿ0-9']+$/g, '')
    .replace(/\*+/g, '');
}

export function maskWordForDisplay(word: string): string {
  const clean = normalizeToken(word);
  if (clean.length <= 2) return '*'.repeat(clean.length || 2);
  return `${clean[0]}${'•'.repeat(Math.max(2, clean.length - 2))}${clean[clean.length - 1]}`;
}

export function checkWordProfanity(
  rawWord: string,
  settings: CensorSettings
): { match: boolean; severity: 'mild' | 'moderate' | 'severe'; source: 'auto' | 'custom'; language?: string } | null {
  const normalized = normalizeToken(rawWord);
  if (!normalized || normalized.length < 2) return null;

  const allowSet = new Set(settings.customAllowlist.map((w) => w.toLowerCase().trim()).filter(Boolean));
  if (allowSet.has(normalized) || SAFE_WORDS.has(normalized)) {
    return null;
  }

  const blockSet = new Set(settings.customBlocklist.map((w) => w.toLowerCase().trim()).filter(Boolean));
  if (blockSet.has(normalized)) {
    return { match: true, severity: 'severe', source: 'custom' };
  }

  const allowedSeverities = INTENSITY_SEVERITIES[settings.intensity];
  const activeLanguages = new Set(settings.languages.length ? settings.languages : ['en']);

  const entry = PROFANITY_LEXICON.find(
    (item) =>
      item.word === normalized &&
      allowedSeverities.includes(item.severity) &&
      (activeLanguages.has('all') || activeLanguages.has(item.language))
  );

  if (entry) {
    return { match: true, severity: entry.severity, source: 'auto', language: entry.language };
  }

  return null;
}

export function detectMarkersFromLyrics(
  lyrics: LyricLine[],
  settings: CensorSettings,
  existingManualMarkers: CensorMarker[] = []
): CensorMarker[] {
  const markers: CensorMarker[] = [];

  for (const line of lyrics) {
    for (const token of line.words) {
      const hit = checkWordProfanity(token.word, settings);
      if (hit) {
        markers.push({
          id: `auto-${token.id}`,
          word: normalizeToken(token.word),
          start: token.start,
          end: token.end,
          enabled: true,
          source: hit.source,
          severity: hit.severity,
          language: hit.language,
        });
      }
    }
  }

  // Keep user's manual markers that don't overlap an identical timestamp
  const manual = existingManualMarkers.filter((m) => m.source === 'manual');
  return [...markers, ...manual].sort((a, b) => a.start - b.start);
}

export const DEFAULT_CENSOR_SETTINGS: CensorSettings = {
  mode: 'instrumental',
  intensity: 'moderate',
  paddingMs: 45,
  beepFrequency: 1000,
  beepVolume: 0.28,
  fadeMs: 18,
  customBlocklist: [],
  customAllowlist: [],
  languages: ['en', 'es', 'fr', 'de', 'pt'],
};
