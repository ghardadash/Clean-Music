import { LyricLine, WordToken } from '../types';

function makeId(prefix: string, idx: number): string {
  return `${prefix}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Splits a line of text into evenly distributed word-level timestamps between start and end.
 * Weights longer words slightly more so karaoke timing feels natural.
 */
export function distributeWords(
  text: string,
  lineStart: number,
  lineEnd: number,
  lineIndex: number
): WordToken[] {
  const rawWords = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (rawWords.length === 0) return [];

  const duration = Math.max(0.25, lineEnd - lineStart);
  const weights = rawWords.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = lineStart;
  return rawWords.map((word, i) => {
    const wDur = (weights[i] / totalWeight) * duration;
    const start = Number(cursor.toFixed(3));
    const end = Number(Math.min(lineEnd, cursor + wDur).toFixed(3));
    cursor += wDur;
    return {
      id: `w-${lineIndex}-${i}`,
      word,
      start,
      end,
      confidence: 0.92,
    };
  });
}

/**
 * Parses LRC format ([mm:ss.xx] Lyric text) into synced LyricLines with word-level timestamps.
 */
export function parseLrcLyrics(lrc: string, totalDuration: number): LyricLine[] {
  const rows = lrc.split(/\r?\n/);
  const timed: Array<{ start: number; text: string }> = [];

  for (const row of rows) {
    const match = row.match(/^\s*\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const min = parseInt(match[1], 10);
    const sec = parseInt(match[2], 10);
    const msRaw = match[3] ? match[3].padEnd(3, '0') : '000';
    const ms = parseInt(msRaw, 10);
    const text = match[4].trim();
    if (!text) continue;
    timed.push({ start: min * 60 + sec + ms / 1000, text });
  }

  timed.sort((a, b) => a.start - b.start);
  return timed.map((item, idx) => {
    const nextStart = timed[idx + 1]?.start ?? Math.max(item.start + 3.5, totalDuration);
    const end = Math.min(nextStart - 0.08, item.start + Math.max(2.0, nextStart - item.start));
    return {
      id: makeId('line', idx),
      start: item.start,
      end: Math.max(item.start + 0.5, end),
      text: item.text,
      words: distributeWords(item.text, item.start, Math.max(item.start + 0.5, end), idx),
    };
  });
}

/**
 * Parses plain text lyrics and distributes them across the song duration with word-level timestamps.
 */
export function parsePlainLyrics(text: string, totalDuration: number): LyricLine[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const usableDuration = Math.max(lines.length * 1.5, totalDuration - 1.0);
  const startOffset = Math.min(0.8, totalDuration * 0.04);
  const lineDur = usableDuration / lines.length;

  return lines.map((lineText, idx) => {
    const start = Number((startOffset + idx * lineDur).toFixed(2));
    const end = Number((start + lineDur * 0.92).toFixed(2));
    return {
      id: makeId('line', idx),
      start,
      end,
      text: lineText,
      words: distributeWords(lineText, start, end, idx),
    };
  });
}

/**
 * Auto-detects LRC vs plain text and returns synced LyricLine[].
 */
export function parseAnyLyrics(input: string, totalDuration: number): LyricLine[] {
  if (/^\s*\[\d{1,2}:\d{2}/m.test(input)) {
    const lrc = parseLrcLyrics(input, totalDuration);
    if (lrc.length > 0) return lrc;
  }
  return parsePlainLyrics(input, totalDuration);
}

/**
 * Demo track lyrics precisely aligned with the center-panned vocal cues in createDemoSongBlob().
 */
export function getDemoLyrics(): LyricLine[] {
  const lines: Array<{ start: number; end: number; words: Array<[string, number, number]> }> = [
    {
      start: 0.8,
      end: 4.5,
      words: [
        ['Midnight', 0.8, 1.5],
        ['city', 1.5, 2.0],
        ['lights', 2.0, 2.5],
        ['feel', 2.5, 3.05],
        ['damn', 3.1, 3.7],
        ['good', 3.75, 4.15],
        ['tonight', 4.15, 4.55],
      ],
    },
    {
      start: 4.8,
      end: 8.2,
      words: [
        ['Turn', 4.8, 5.2],
        ['the', 5.2, 5.45],
        ['bass', 5.45, 5.95],
        ['up,', 5.95, 6.35],
        ['shit', 6.4, 7.0],
        ['hits', 7.05, 7.5],
        ['different', 7.5, 8.2],
      ],
    },
    {
      start: 8.6,
      end: 12.4,
      words: [
        ['Cruising', 8.6, 9.2],
        ['through', 9.2, 9.6],
        ['the', 9.6, 9.9],
        ['noise', 9.9, 10.55],
        ['no', 10.2, 10.55],
        ['bullshit', 10.6, 11.2],
        ['in', 11.25, 11.5],
        ['our', 11.5, 11.8],
        ['lane', 11.8, 12.4],
      ],
    },
    {
      start: 12.8,
      end: 16.4,
      words: [
        ['Every', 12.8, 13.3],
        ['single', 13.3, 13.9],
        ['track', 13.9, 14.45],
        ['fucking', 14.5, 15.1],
        ['shines', 15.15, 15.75],
        ['so', 15.75, 16.0],
        ['bright', 16.0, 16.4],
      ],
    },
    {
      start: 16.8,
      end: 20.6,
      words: [
        ['Keep', 16.8, 17.25],
        ['the', 17.25, 17.5],
        ['classic', 17.5, 18.05],
        ['groove,', 18.05, 18.65],
        ['hell', 18.7, 19.3],
        ['yeah', 19.35, 19.85],
        ['we', 19.85, 20.1],
        ['roll', 20.1, 20.6],
      ],
    },
    {
      start: 21.0,
      end: 25.0,
      words: [
        ['Original', 21.0, 21.7],
        ['or', 21.7, 21.95],
        ['clean,', 21.95, 22.7],
        ['bitch', 22.8, 23.4],
        ['watch', 23.45, 23.9],
        ['it', 23.9, 24.15],
        ['fade', 24.15, 24.6],
        ['out', 24.6, 25.0],
      ],
    },
  ];

  return lines.map((line, lIdx) => ({
    id: `demo-line-${lIdx}`,
    start: line.start,
    end: line.end,
    text: line.words.map((w) => w[0]).join(' '),
    words: line.words.map(([word, start, end], wIdx) => ({
      id: `demo-w-${lIdx}-${wIdx}`,
      word,
      start,
      end,
      confidence: 0.99,
    })),
  }));
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
