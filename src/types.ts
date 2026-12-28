export type CensorMode = 'silence' | 'beep' | 'instrumental';

export type CensorIntensity = 'mild' | 'moderate' | 'strict';

export interface WordToken {
  id: string;
  word: string;
  start: number; // seconds
  end: number;   // seconds
  confidence?: number;
  flagged?: boolean;
  severity?: 'mild' | 'moderate' | 'severe';
  reason?: 'dictionary' | 'custom' | 'manual';
}

export interface LyricLine {
  id: string;
  start: number;
  end: number;
  text: string;
  words: WordToken[];
}

export interface CensorMarker {
  id: string;
  word: string;
  start: number;
  end: number;
  enabled: boolean;
  source: 'auto' | 'custom' | 'manual';
  severity: 'mild' | 'moderate' | 'severe';
  language?: string;
}

export interface CensorSettings {
  mode: CensorMode;
  intensity: CensorIntensity;
  paddingMs: number;
  beepFrequency: number;
  beepVolume: number;
  fadeMs: number;
  customBlocklist: string[];
  customAllowlist: string[];
  languages: string[];
}

export interface SongRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string; // data URL or generated gradient token
  duration: number;
  fileName: string;
  fileSize: number;
  mimeType: string;
  language: string;
  createdAt: number;
  updatedAt: number;
  lyrics: LyricLine[];
  markers: CensorMarker[];
  isDemo?: boolean;
  hasCleanAudio: boolean;
  cleanProcessedAt?: number;
  cleanModeUsed?: CensorMode;
  // Blobs stored in IndexedDB separately or alongside
  originalBlob?: Blob;
  cleanBlob?: Blob;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  songIds: string[];
  createdAt: number;
}

export type LibraryFilter = 'all' | 'artists' | 'albums' | 'playlists';
export type AppView = 'player' | 'library' | 'settings';
export type AudioVersion = 'clean' | 'original';
