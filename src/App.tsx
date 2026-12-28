import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronRight,
  Download,
  FileAudio,
  FolderPlus,
  ListMusic,
  Mic2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Shield,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  AppView,
  AudioVersion,
  CensorMarker,
  CensorMode,
  CensorSettings,
  LibraryFilter,
  Playlist,
  SongRecord,
} from './types';
import {
  DEFAULT_CENSOR_SETTINGS,
  detectMarkersFromLyrics,
  maskWordForDisplay,
  normalizeToken,
} from './lib/profanity';
import { createDemoSongBlob, processCleanAudio } from './lib/audioCensor';
import { formatTime, getDemoLyrics, parseAnyLyrics } from './lib/lyrics';
import { extractAudioMetadata } from './lib/metadata';
import {
  deleteSongById,
  getAllPlaylists,
  getAllSongs,
  loadCensorSettings,
  saveCensorSettings,
  savePlaylist,
  saveSong,
} from './lib/db';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
];

export default function App() {
  const [view, setView] = useState<AppView>('player');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [songs, setSongs] = useState<SongRecord[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [audioVersion, setAudioVersion] = useState<AudioVersion>('clean');
  const [settings, setSettings] = useState<CensorSettings>(DEFAULT_CENSOR_SETTINGS);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Processing & UI state
  const [isProcessing, setIsProcessing] = useState(false);
  const [processProgress, setProcessProgress] = useState(0);
  const [processMessage, setProcessMessage] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [showMarkerModal, setShowMarkerModal] = useState(false);
  const [newMarkerWord, setNewMarkerWord] = useState('');
  const [newMarkerStart, setNewMarkerStart] = useState('');
  const [newMarkerEnd, setNewMarkerEnd] = useState('');
  const [customBlockInput, setCustomBlockInput] = useState('');
  const [customAllowInput, setCustomAllowInput] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);

  const currentSong = useMemo(
    () => songs.find((s) => s.id === currentSongId) ?? songs[0] ?? null,
    [songs, currentSongId]
  );

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Initial load from IndexedDB + seed built-in demo song if empty
  useEffect(() => {
    (async () => {
      try {
        const savedSettings = await loadCensorSettings();
        const activeSettings = savedSettings ?? DEFAULT_CENSOR_SETTINGS;
        setSettings(activeSettings);

        const [storedSongs, storedPlaylists] = await Promise.all([
          getAllSongs(),
          getAllPlaylists(),
        ]);
        setPlaylists(storedPlaylists);

        if (storedSongs.length > 0) {
          setSongs(storedSongs);
          setCurrentSongId(storedSongs[0].id);
        } else {
          // Seed demo track with real synthesized audio and synced explicit lyrics
          const demoBlob = createDemoSongBlob(28);
          const demoLyrics = getDemoLyrics();
          const demoMarkers = detectMarkersFromLyrics(demoLyrics, activeSettings);
          const { cleanBlob, duration: demoDur } = await processCleanAudio(
            demoBlob,
            demoMarkers,
            activeSettings
          );

          const demoSong: SongRecord = {
            id: 'demo-midnight-lights',
            title: 'Midnight Lights (Demo)',
            artist: 'Clean Music Studio',
            album: 'Interactive Preview',
            duration: demoDur,
            fileName: 'midnight-lights-demo.wav',
            fileSize: demoBlob.size,
            mimeType: 'audio/wav',
            language: 'en',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            lyrics: demoLyrics,
            markers: demoMarkers,
            isDemo: true,
            hasCleanAudio: true,
            cleanProcessedAt: Date.now(),
            cleanModeUsed: activeSettings.mode,
            originalBlob: demoBlob,
            cleanBlob,
          };

          await saveSong(demoSong);
          setSongs([demoSong]);
          setCurrentSongId(demoSong.id);
        }
      } catch (err) {
        console.error('Initialization failed:', err);
      }
    })();
  }, []);

  // Load selected song + version into audio element while preserving playback position
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;

    const blob =
      audioVersion === 'clean' && currentSong.cleanBlob
        ? currentSong.cleanBlob
        : currentSong.originalBlob;

    if (!blob) return;

    const wasPlaying = !audio.paused;
    const savedTime = audio.dataset.songId === currentSong.id ? audio.currentTime : 0;

    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    activeUrlRef.current = url;

    audio.src = url;
    audio.dataset.songId = currentSong.id;
    audio.playbackRate = playbackRate;
    audio.volume = isMuted ? 0 : volume;

    const onLoaded = () => {
      if (savedTime > 0 && savedTime < audio.duration) {
        audio.currentTime = savedTime;
      }
      setDuration(audio.duration || currentSong.duration);
      if (wasPlaying) {
        audio.play().catch(() => {});
      }
    };

    audio.addEventListener('loadedmetadata', onLoaded, { once: true });
    audio.load();

    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
    };
  }, [currentSong?.id, currentSong?.cleanProcessedAt, audioVersion]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Active lyric line & word lookup for karaoke highlight
  const activeLineIndex = useMemo(() => {
    if (!currentSong || currentSong.lyrics.length === 0) return -1;
    const idx = currentSong.lyrics.findIndex(
      (line) => currentTime >= line.start - 0.1 && currentTime <= line.end + 0.15
    );
    if (idx !== -1) return idx;
    // Fallback to nearest previous line
    let prev = -1;
    for (let i = 0; i < currentSong.lyrics.length; i++) {
      if (currentSong.lyrics[i].start <= currentTime) prev = i;
    }
    return prev;
  }, [currentSong, currentTime]);

  // Auto-scroll active lyric line into view
  useEffect(() => {
    if (activeLineIndex < 0 || !lyricsContainerRef.current) return;
    const el = lyricsContainerRef.current.querySelector(`[data-line-idx="${activeLineIndex}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIndex]);

  const activeMarkersForSong = useMemo(
    () => (currentSong ? currentSong.markers.filter((m) => m.enabled) : []),
    [currentSong]
  );

  // Check if a word is currently censored by any enabled marker
  const isWordCensored = (wordStart: number, wordEnd: number, wordText: string): CensorMarker | undefined => {
    if (!currentSong) return undefined;
    const norm = normalizeToken(wordText);
    return currentSong.markers.find(
      (m) =>
        m.enabled &&
        ((Math.abs(m.start - wordStart) < 0.12 && Math.abs(m.end - wordEnd) < 0.18) ||
          (norm && m.word === norm && m.start <= wordEnd + 0.1 && m.end >= wordStart - 0.1))
    );
  };

  // Re-process clean audio for a song
  const reprocessSong = async (
    song: SongRecord,
    overrideMarkers?: CensorMarker[],
    overrideSettings?: CensorSettings
  ) => {
    if (!song.originalBlob) return;
    const useSettings = overrideSettings ?? settings;
    const useMarkers = overrideMarkers ?? song.markers;

    setIsProcessing(true);
    setProcessProgress(5);
    setProcessMessage(`Processing clean audio (${useSettings.mode})...`);

    try {
      const { cleanBlob, duration: procDur, censoredCount } = await processCleanAudio(
        song.originalBlob,
        useMarkers,
        useSettings,
        (pct) => setProcessProgress(pct)
      );

      const updated: SongRecord = {
        ...song,
        duration: procDur || song.duration,
        markers: useMarkers,
        cleanBlob,
        hasCleanAudio: true,
        cleanProcessedAt: Date.now(),
        cleanModeUsed: useSettings.mode,
        updatedAt: Date.now(),
      };

      await saveSong(updated);
      setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      showToast(`Clean version ready (${censoredCount} censored word${censoredCount === 1 ? '' : 's'})`);
    } catch (err) {
      console.error(err);
      showToast('Failed to process audio file.');
    } finally {
      setIsProcessing(false);
      setProcessProgress(0);
      setProcessMessage('');
    }
  };

  // Handle importing audio files
  const handleImportFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) =>
      f.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac|webm)$/i.test(f.name)
    );
    if (files.length === 0) {
      showToast('Please select an MP3, WAV, FLAC, M4A, or OGG audio file.');
      return;
    }

    for (const file of files) {
      setIsProcessing(true);
      setProcessProgress(10);
      setProcessMessage(`Importing ${file.name}...`);

      try {
        const meta = await extractAudioMetadata(file);
        let importedLyrics = meta.embeddedLyrics
          ? parseAnyLyrics(meta.embeddedLyrics, 180)
          : [];
        let importedMarkers =
          importedLyrics.length > 0
            ? detectMarkersFromLyrics(importedLyrics, settings)
            : [];

        let { cleanBlob, duration: audioDur } = await processCleanAudio(
          file,
          importedMarkers,
          settings,
          (pct) => setProcessProgress(pct)
        );

        // If plain embedded lyrics were present (without LRC timestamps), re-align to exact audio duration and re-process
        if (meta.embeddedLyrics && !/^\s*\[\d{1,2}:\d{2}/m.test(meta.embeddedLyrics) && audioDur > 0) {
          importedLyrics = parseAnyLyrics(meta.embeddedLyrics, audioDur);
          importedMarkers = detectMarkersFromLyrics(importedLyrics, settings);
          const reprocessed = await processCleanAudio(file, importedMarkers, settings);
          cleanBlob = reprocessed.cleanBlob;
          audioDur = reprocessed.duration || audioDur;
        }

        const newSong: SongRecord = {
          id: `song-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          artworkUrl: meta.artworkUrl,
          duration: audioDur,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'audio/mpeg',
          language: 'en',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          lyrics: importedLyrics,
          markers: importedMarkers,
          hasCleanAudio: true,
          cleanProcessedAt: Date.now(),
          cleanModeUsed: settings.mode,
          originalBlob: file,
          cleanBlob,
        };

        await saveSong(newSong);
        setSongs((prev) => [newSong, ...prev]);
        setCurrentSongId(newSong.id);
        setAudioVersion('clean');
        setView('player');
        if (importedLyrics.length > 0) {
          showToast(
            `Imported "${meta.title}" — extracted lyrics & censored ${importedMarkers.length} word${importedMarkers.length === 1 ? '' : 's'}!`
          );
        } else {
          showToast(`Imported "${meta.title}" — add lyrics to auto-censor!`);
        }
      } catch (err) {
        console.error('Import error:', err);
        showToast(`Could not decode ${file.name}`);
      } finally {
        setIsProcessing(false);
        setProcessProgress(0);
        setProcessMessage('');
      }
    }
  };

  // Drag & Drop handlers
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      handleImportFiles(e.dataTransfer.files);
    }
  };

  // Save pasted/imported lyrics and auto-detect profanity + re-process audio
  const handleSaveLyrics = async () => {
    if (!currentSong) return;
    const parsed = parseAnyLyrics(lyricsDraft, currentSong.duration || 30);
    const manualOnly = currentSong.markers.filter((m) => m.source === 'manual');
    const detected = detectMarkersFromLyrics(parsed, settings, manualOnly);

    const updatedSong: SongRecord = {
      ...currentSong,
      lyrics: parsed,
      markers: detected,
      updatedAt: Date.now(),
    };

    setShowLyricsModal(false);
    await reprocessSong(updatedSong, detected);
  };

  // Toggle an individual censor marker on/off
  const toggleMarker = async (markerId: string) => {
    if (!currentSong) return;
    const updatedMarkers = currentSong.markers.map((m) =>
      m.id === markerId ? { ...m, enabled: !m.enabled } : m
    );
    await reprocessSong(currentSong, updatedMarkers);
  };

  // Delete a marker
  const removeMarker = async (markerId: string) => {
    if (!currentSong) return;
    const updatedMarkers = currentSong.markers.filter((m) => m.id !== markerId);
    await reprocessSong(currentSong, updatedMarkers);
  };

  // Add manual censor marker
  const handleAddManualMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSong) return;
    const start = parseFloat(newMarkerStart);
    const end = parseFloat(newMarkerEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      showToast('Enter valid start and end timestamps (in seconds).');
      return;
    }

    const newMarker: CensorMarker = {
      id: `manual-${Date.now()}`,
      word: newMarkerWord.trim() || 'custom',
      start: Math.max(0, start),
      end: Math.min(currentSong.duration || end, end),
      enabled: true,
      source: 'manual',
      severity: 'severe',
    };

    const updatedMarkers = [...currentSong.markers, newMarker].sort((a, b) => a.start - b.start);
    setNewMarkerWord('');
    setNewMarkerStart('');
    setNewMarkerEnd('');
    setShowMarkerModal(false);
    await reprocessSong(currentSong, updatedMarkers);
  };

  // Save settings & persist
  const updateSettings = async (patch: Partial<CensorSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveCensorSettings(next);
  };

  const applySettingsToCurrentSong = async () => {
    if (!currentSong) return;
    const manualOnly = currentSong.markers.filter((m) => m.source === 'manual');
    const reDetected =
      currentSong.lyrics.length > 0
        ? detectMarkersFromLyrics(currentSong.lyrics, settings, manualOnly)
        : currentSong.markers;
    await reprocessSong(currentSong, reDetected, settings);
  };

  // Playback controls
  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  const seekTo = (time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(duration || 0, time));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const skipTrack = (dir: -1 | 1) => {
    if (songs.length === 0 || !currentSong) return;
    const idx = songs.findIndex((s) => s.id === currentSong.id);
    const nextIdx = (idx + dir + songs.length) % songs.length;
    setCurrentSongId(songs[nextIdx].id);
  };

  // Download clean or original audio
  const downloadAudio = (song: SongRecord, version: AudioVersion) => {
    const blob = version === 'clean' ? song.cleanBlob : song.originalBlob;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeTitle = song.title.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'song';
    const ext = version === 'clean' ? 'wav' : song.fileName.split('.').pop() || 'mp3';
    a.download = `${safeTitle} (${version === 'clean' ? 'Clean' : 'Original'}).${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloading ${version === 'clean' ? 'Clean WAV' : 'Original'}...`);
  };

  const handleDeleteSong = async (song: SongRecord) => {
    await deleteSongById(song.id);
    const next = songs.filter((s) => s.id !== song.id);
    setSongs(next);
    if (currentSongId === song.id) {
      setCurrentSongId(next[0]?.id ?? null);
    }
    showToast(`Removed "${song.title}"`);
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const pl: Playlist = {
      id: `pl-${Date.now()}`,
      name: newPlaylistName.trim(),
      songIds: currentSong ? [currentSong.id] : [],
      createdAt: Date.now(),
    };
    await savePlaylist(pl);
    setPlaylists((prev) => [...prev, pl]);
    setNewPlaylistName('');
    setShowNewPlaylist(false);
    showToast(`Created playlist "${pl.name}"`);
  };

  const filteredSongs = useMemo(() => {
    let list = songs;
    if (libraryFilter === 'playlists' && activePlaylistId) {
      const pl = playlists.find((p) => p.id === activePlaylistId);
      list = pl ? list.filter((s) => pl.songIds.includes(s.id)) : [];
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          s.album.toLowerCase().includes(q)
      );
    }
    return list;
  }, [songs, libraryFilter, activePlaylistId, playlists, searchQuery]);

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#09090b] text-zinc-100 select-none overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Hidden audio element */}
      <audio
        ref={audioRef}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime ?? 0)}
        onEnded={() => skipTrack(1)}
      />

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Drag Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center border-2 border-dashed border-emerald-400 m-3 rounded-2xl pointer-events-none">
          <div className="text-center">
            <Upload className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
            <p className="text-2xl font-semibold">Drop your song to censor</p>
            <p className="text-zinc-400 mt-1 text-sm">MP3, WAV, FLAC, M4A, OGG — processed locally</p>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar */}
        <aside className="w-64 shrink-0 bg-[#0d0d10] border-r border-white/6 flex flex-col p-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2 mb-6">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <ShieldCheck className="w-5 h-5 text-zinc-950" />
            </div>
            <div>
              <h1 className="font-bold text-base tracking-tight leading-none">Clean Music</h1>
              <p className="text-[11px] text-zinc-500 mt-0.5">Auto Audio Censorship</p>
            </div>
          </div>

          {/* Import CTA */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full mb-5 flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold py-2.5 px-4 rounded-xl transition cursor-pointer shadow-lg shadow-emerald-500/15 text-sm"
          >
            <Upload className="w-4 h-4" />
            Import Song
          </button>

          {/* Navigation */}
          <nav className="space-y-1">
            {[
              { id: 'player' as AppView, label: 'Now Playing', icon: AudioLines },
              { id: 'library' as AppView, label: 'Library', icon: ListMusic },
              { id: 'settings' as AppView, label: 'Censor Settings', icon: Sliders },
            ].map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-white/10 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : ''}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Playlists */}
          <div className="mt-7 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">
                Playlists
              </span>
              <button
                onClick={() => setShowNewPlaylist((v) => !v)}
                className="text-zinc-500 hover:text-white transition cursor-pointer"
                title="New Playlist"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>

            {showNewPlaylist && (
              <form onSubmit={handleCreatePlaylist} className="mb-2 flex gap-1.5">
                <input
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="Playlist name..."
                  className="flex-1 min-w-0 bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
                  autoFocus
                />
                <button
                  type="submit"
                  className="bg-emerald-500 text-zinc-950 rounded-lg px-2 text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </form>
            )}

            <div className="space-y-1 overflow-y-auto flex-1 pr-1">
              {playlists.length === 0 ? (
                <p className="text-xs text-zinc-600 px-2 py-2">
                  Organize clean versions into playlists.
                </p>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    onClick={() => {
                      setLibraryFilter('playlists');
                      setActivePlaylistId(pl.id);
                      setView('library');
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-zinc-300 hover:bg-white/5 transition cursor-pointer"
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="text-zinc-600">{pl.songIds.length}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Local Processing Badge */}
          <div className="mt-4 p-3 rounded-xl bg-white/[0.03] border border-white/6">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
              <Shield className="w-3.5 h-3.5" />
              100% Local Processing
            </div>
            <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
              Audio stays on your device. Originals are preserved untouched in IndexedDB.
            </p>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-gradient-to-b from-[#131716] via-[#0b0b0e] to-[#09090b]">
          {/* Processing Banner */}
          {isProcessing && (
            <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-6 py-2.5 flex items-center gap-4">
              <Sparkles className="w-4 h-4 text-emerald-400 animate-pulse" />
              <div className="flex-1">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-emerald-200 font-medium">{processMessage}</span>
                  <span className="text-emerald-400">{processProgress}%</span>
                </div>
                <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-200"
                    style={{ width: `${processProgress}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* VIEW: NOW PLAYING */}
          {view === 'player' && (
            <div className="flex-1 min-h-0 grid grid-cols-12 gap-6 p-6 overflow-hidden">
              {/* Left Column: Artwork + Info + Markers */}
              <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0 overflow-y-auto pr-1">
                {currentSong ? (
                  <>
                    {/* Large Album Artwork */}
                    <div className="relative aspect-square max-h-[300px] w-full mx-auto rounded-2xl overflow-hidden shadow-2xl shadow-black/60 border border-white/10 bg-gradient-to-br from-emerald-900/60 via-zinc-900 to-teal-950 flex items-center justify-center shrink-0">
                      {currentSong.artworkUrl ? (
                        <img
                          src={currentSong.artworkUrl}
                          alt={currentSong.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center p-6">
                          <div className="w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center mx-auto mb-3">
                            <FileAudio className="w-9 h-9 text-emerald-400" />
                          </div>
                          <p className="text-xs uppercase tracking-widest text-emerald-300/80 font-semibold">
                            {currentSong.cleanModeUsed ?? settings.mode} mode
                          </p>
                        </div>
                      )}
                      <span
                        className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md border ${
                          audioVersion === 'clean'
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                            : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                        }`}
                      >
                        {audioVersion === 'clean' ? 'CLEAN VERSION' : 'ORIGINAL'}
                      </span>
                    </div>

                    {/* Title & Actions */}
                    <div className="mt-5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-2xl font-bold tracking-tight truncate">
                          {currentSong.title}
                        </h2>
                        <p className="text-sm text-zinc-400 mt-0.5 truncate">
                          {currentSong.artist} · {currentSong.album}
                        </p>
                      </div>
                      <button
                        onClick={() => downloadAudio(currentSong, 'clean')}
                        className="shrink-0 flex items-center gap-1.5 bg-white/8 hover:bg-white/15 border border-white/10 px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer"
                        title="Download processed Clean WAV"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-400" />
                        Save Clean
                      </button>
                    </div>

                    {/* Instant Original <-> Clean Switcher */}
                    <div className="mt-4 bg-zinc-900/90 border border-white/8 p-1 rounded-xl grid grid-cols-2 gap-1">
                      <button
                        onClick={() => setAudioVersion('clean')}
                        className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          audioVersion === 'clean'
                            ? 'bg-emerald-500 text-zinc-950 shadow'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Clean ({activeMarkersForSong.length} censored)
                      </button>
                      <button
                        onClick={() => setAudioVersion('original')}
                        className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          audioVersion === 'original'
                            ? 'bg-amber-500 text-zinc-950 shadow'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <AudioLines className="w-3.5 h-3.5" />
                        Original Explicit
                      </button>
                    </div>

                    {/* Censor Markers List */}
                    <div className="mt-5 bg-white/[0.03] border border-white/6 rounded-2xl p-4 flex-1 min-h-[160px] flex flex-col">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          Censor Markers ({currentSong.markers.length})
                        </h3>
                        <button
                          onClick={() => {
                            setNewMarkerStart(currentTime.toFixed(2));
                            setNewMarkerEnd((currentTime + 0.5).toFixed(2));
                            setShowMarkerModal(true);
                          }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Marker
                        </button>
                      </div>

                      {currentSong.markers.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">
                          No censor markers yet. Import lyrics to detect profanity automatically, or add one manually.
                        </p>
                      ) : (
                        <div className="space-y-1.5 overflow-y-auto pr-1 max-h-48">
                          {currentSong.markers.map((marker) => (
                            <div
                              key={marker.id}
                              className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs transition ${
                                marker.enabled
                                  ? 'bg-emerald-500/8 border-emerald-500/20'
                                  : 'bg-zinc-900/60 border-white/5 opacity-55'
                              }`}
                            >
                              <button
                                onClick={() => seekTo(marker.start)}
                                className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                              >
                                <span className="font-mono text-[11px] text-zinc-400 shrink-0">
                                  {marker.start.toFixed(2)}s
                                </span>
                                <span className="font-semibold text-zinc-100 truncate">
                                  {audioVersion === 'clean'
                                    ? maskWordForDisplay(marker.word)
                                    : marker.word}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${
                                    marker.severity === 'severe'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : marker.severity === 'moderate'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-zinc-700 text-zinc-300'
                                  }`}
                                >
                                  {marker.severity}
                                </span>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() => toggleMarker(marker.id)}
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                    marker.enabled
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-zinc-800 text-zinc-400'
                                  }`}
                                >
                                  {marker.enabled ? 'ON' : 'OFF'}
                                </button>
                                <button
                                  onClick={() => removeMarker(marker.id)}
                                  className="text-zinc-500 hover:text-rose-400 p-1 cursor-pointer"
                                  title="Remove marker"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-8 border border-dashed border-white/10 rounded-2xl">
                    <Upload className="w-10 h-10 text-zinc-600 mb-3" />
                    <p className="text-zinc-300 font-medium">No song selected</p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Import any audio file to get started.
                    </p>
                  </div>
                )}
              </div>

              {/* Right Column: Karaoke Synchronized Lyrics */}
              <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0 bg-white/[0.025] border border-white/6 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-white/6 flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5">
                    <Mic2 className="w-4 h-4 text-emerald-400" />
                    <h3 className="font-semibold text-sm">Synchronized Karaoke Lyrics</h3>
                    <span className="text-[11px] text-zinc-500 hidden sm:inline">
                      Click any word to seek
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setLyricsDraft(
                        currentSong?.lyrics
                          .map((l) => l.text)
                          .join('\n') ?? ''
                      );
                      setShowLyricsModal(true);
                    }}
                    className="flex items-center gap-1.5 text-xs bg-white/8 hover:bg-white/15 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-emerald-400" />
                    {currentSong?.lyrics.length ? 'Edit / Sync Lyrics' : 'Add & Auto-Censor Lyrics'}
                  </button>
                </div>

                <div
                  ref={lyricsContainerRef}
                  className="flex-1 overflow-y-auto px-8 py-8 space-y-6"
                >
                  {!currentSong || currentSong.lyrics.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                      <Mic2 className="w-10 h-10 text-zinc-700 mb-3" />
                      <p className="font-medium text-zinc-300">No lyrics synced yet</p>
                      <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                        Paste lyrics or import an <code className="text-zinc-300">.LRC</code> file. Clean Music will generate word-level timestamps, detect explicit words across multiple languages, and censor the audio locally.
                      </p>
                      <button
                        onClick={() => {
                          setLyricsDraft('');
                          setShowLyricsModal(true);
                        }}
                        className="mt-4 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs px-4 py-2 rounded-xl cursor-pointer transition"
                      >
                        Add Lyrics & Auto-Censor
                      </button>
                    </div>
                  ) : (
                    currentSong.lyrics.map((line, lIdx) => {
                      const isActiveLine = lIdx === activeLineIndex;
                      const isPast = lIdx < activeLineIndex;
                      return (
                        <div
                          key={line.id}
                          data-line-idx={lIdx}
                          className={`transition-all duration-300 ${
                            isActiveLine
                              ? 'scale-[1.01] opacity-100'
                              : isPast
                              ? 'opacity-45 hover:opacity-75'
                              : 'opacity-65 hover:opacity-90'
                          }`}
                        >
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1.5 leading-snug">
                            {line.words.map((token) => {
                              const isCurrentWord =
                                currentTime >= token.start - 0.05 && currentTime <= token.end + 0.08;
                              const censored = isWordCensored(token.start, token.end, token.word);
                              const displayText =
                                censored && audioVersion === 'clean'
                                  ? maskWordForDisplay(token.word)
                                  : token.word;

                              return (
                                <button
                                  key={token.id}
                                  onClick={() => seekTo(token.start)}
                                  title={`${token.start.toFixed(2)}s${censored ? ' · Censored' : ''}`}
                                  className={`text-2xl sm:text-3xl font-bold tracking-tight transition-all duration-150 cursor-pointer rounded-md ${
                                    censored
                                      ? audioVersion === 'clean'
                                        ? 'px-1.5 py-0.5 bg-emerald-500/18 text-emerald-300 border border-emerald-400/30 text-xl sm:text-2xl'
                                        : 'px-1.5 py-0.5 bg-rose-500/18 text-rose-300 border border-rose-400/30'
                                      : isCurrentWord
                                      ? 'text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                                      : isActiveLine
                                      ? 'text-white'
                                      : 'text-zinc-400'
                                  }`}
                                >
                                  {displayText}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* VIEW: LIBRARY */}
          {view === 'library' && (
            <div className="flex-1 min-h-0 flex flex-col p-6 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">Your Library</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {songs.length} song{songs.length === 1 ? '' : 's'} stored locally · originals preserved untouched
                  </p>
                </div>

                <div className="relative w-64">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, artist, album..."
                    className="w-full bg-zinc-900 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-2 mb-4">
                {(['all', 'artists', 'albums', 'playlists'] as LibraryFilter[]).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => {
                      setLibraryFilter(tab);
                      if (tab !== 'playlists') setActivePlaylistId(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium capitalize transition cursor-pointer ${
                      libraryFilter === tab
                        ? 'bg-emerald-500 text-zinc-950 font-semibold'
                        : 'bg-white/6 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {/* Song List */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {filteredSongs.length === 0 ? (
                  <div className="text-center py-16 text-zinc-500 text-sm">
                    No matching songs found.
                  </div>
                ) : (
                  filteredSongs.map((song) => {
                    const active = song.id === currentSong?.id;
                    const enabledCount = song.markers.filter((m) => m.enabled).length;
                    return (
                      <div
                        key={song.id}
                        className={`flex items-center justify-between gap-4 p-3 rounded-xl border transition ${
                          active
                            ? 'bg-emerald-500/8 border-emerald-500/25'
                            : 'bg-white/[0.025] border-white/5 hover:bg-white/[0.05]'
                        }`}
                      >
                        <button
                          onClick={() => {
                            setCurrentSongId(song.id);
                            setView('player');
                          }}
                          className="flex items-center gap-3.5 min-w-0 text-left flex-1 cursor-pointer"
                        >
                          <div className="w-11 h-11 rounded-lg bg-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                            {song.artworkUrl ? (
                              <img
                                src={song.artworkUrl}
                                alt={song.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <FileAudio className="w-5 h-5 text-emerald-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-sm truncate text-white">{song.title}</p>
                            <p className="text-xs text-zinc-400 truncate">
                              {song.artist} · {song.album}
                            </p>
                          </div>
                        </button>

                        <div className="hidden md:flex items-center gap-3 shrink-0">
                          <span className="text-xs font-mono text-zinc-400">
                            {formatTime(song.duration)}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
                            {enabledCount} censored
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => downloadAudio(song, 'clean')}
                            className="p-2 rounded-lg hover:bg-white/10 text-emerald-400 cursor-pointer"
                            title="Download Clean WAV"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteSong(song)}
                            className="p-2 rounded-lg hover:bg-rose-500/15 text-zinc-500 hover:text-rose-400 cursor-pointer"
                            title="Delete song"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* VIEW: CENSOR SETTINGS */}
          {view === 'settings' && (
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-3xl mx-auto space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold tracking-tight">Censor Settings</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Customize how profanity is detected and masked in the actual audio file.
                    </p>
                  </div>
                  <button
                    onClick={applySettingsToCurrentSong}
                    disabled={!currentSong || isProcessing}
                    className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Check className="w-4 h-4" />
                    Apply & Re-process Song
                  </button>
                </div>

                {/* Censor Mode */}
                <section className="bg-white/[0.03] border border-white/6 rounded-2xl p-5">
                  <h3 className="text-sm font-semibold mb-3">Replacement Mode</h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    {(
                      [
                        {
                          id: 'instrumental' as CensorMode,
                          title: 'Instrumental Masking',
                          desc: 'Stereo mid/side vocal suppression keeps the beat flowing smoothly.',
                        },
                        {
                          id: 'silence' as CensorMode,
                          title: 'Smooth Silence',
                          desc: 'Cleanly mutes explicit words with cosine fade-out/in.',
                        },
                        {
                          id: 'beep' as CensorMode,
                          title: 'Censor Beep',
                          desc: 'Classic radio-style tone layered at exact word timestamps.',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => updateSettings({ mode: opt.id })}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${
                          settings.mode === opt.id
                            ? 'bg-emerald-500/12 border-emerald-400/50'
                            : 'bg-zinc-900/60 border-white/8 hover:border-white/20'
                        }`}
                      >
                        <p className="font-semibold text-sm text-white">{opt.title}</p>
                        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{opt.desc}</p>
                      </button>
                    ))}
                  </div>

                  {/* Beep controls */}
                  {settings.mode === 'beep' && (
                    <div className="mt-4 pt-4 border-t border-white/6 grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs text-zinc-400 flex justify-between mb-1.5">
                          <span>Beep Frequency</span>
                          <span className="text-white font-mono">{settings.beepFrequency} Hz</span>
                        </label>
                        <input
                          type="range"
                          min={500}
                          max={2200}
                          step={50}
                          value={settings.beepFrequency}
                          onChange={(e) => updateSettings({ beepFrequency: Number(e.target.value) })}
                          className="w-full accent-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-zinc-400 flex justify-between mb-1.5">
                          <span>Beep Volume</span>
                          <span className="text-white font-mono">
                            {Math.round(settings.beepVolume * 100)}%
                          </span>
                        </label>
                        <input
                          type="range"
                          min={0.05}
                          max={0.8}
                          step={0.05}
                          value={settings.beepVolume}
                          onChange={(e) => updateSettings({ beepVolume: Number(e.target.value) })}
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    </div>
                  )}
                </section>

                {/* Intensity & Timing */}
                <section className="bg-white/[0.03] border border-white/6 rounded-2xl p-5 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold mb-2.5">Censorship Intensity</h3>
                    <div className="grid grid-cols-3 gap-2">
                      {(['mild', 'moderate', 'strict'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          onClick={() => updateSettings({ intensity: lvl })}
                          className={`py-2.5 rounded-xl text-xs font-semibold capitalize border transition cursor-pointer ${
                            settings.intensity === lvl
                              ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                              : 'bg-zinc-900 border-white/8 text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {lvl === 'mild'
                            ? 'Mild (Severe only)'
                            : lvl === 'moderate'
                            ? 'Moderate (Balanced)'
                            : 'Strict (All profanity)'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-5">
                    <div>
                      <label className="text-xs text-zinc-400 flex justify-between mb-1.5">
                        <span>Word Padding</span>
                        <span className="text-white font-mono">{settings.paddingMs} ms</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={180}
                        step={5}
                        value={settings.paddingMs}
                        onChange={(e) => updateSettings({ paddingMs: Number(e.target.value) })}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-zinc-400 flex justify-between mb-1.5">
                        <span>Crossfade Smoothing</span>
                        <span className="text-white font-mono">{settings.fadeMs} ms</span>
                      </label>
                      <input
                        type="range"
                        min={4}
                        max={80}
                        step={2}
                        value={settings.fadeMs}
                        onChange={(e) => updateSettings({ fadeMs: Number(e.target.value) })}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>
                </section>

                {/* Languages */}
                <section className="bg-white/[0.03] border border-white/6 rounded-2xl p-5">
                  <h3 className="text-sm font-semibold mb-3">Detection Languages</h3>
                  <div className="flex flex-wrap gap-2">
                    {LANGUAGE_OPTIONS.map((lang) => {
                      const active = settings.languages.includes(lang.code);
                      return (
                        <button
                          key={lang.code}
                          onClick={() => {
                            const next = active
                              ? settings.languages.filter((l) => l !== lang.code)
                              : [...settings.languages, lang.code];
                            updateSettings({ languages: next.length ? next : ['en'] });
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-zinc-900 border-white/8 text-zinc-400'
                          }`}
                        >
                          {lang.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Custom Blocklist & Allowlist */}
                <section className="grid sm:grid-cols-2 gap-4">
                  <div className="bg-white/[0.03] border border-white/6 rounded-2xl p-4">
                    <h3 className="text-sm font-semibold mb-2">Custom Blocklist</h3>
                    <p className="text-[11px] text-zinc-500 mb-3">Always censor these words.</p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const w = customBlockInput.trim().toLowerCase();
                        if (!w || settings.customBlocklist.includes(w)) return;
                        updateSettings({ customBlocklist: [...settings.customBlocklist, w] });
                        setCustomBlockInput('');
                      }}
                      className="flex gap-1.5 mb-3"
                    >
                      <input
                        value={customBlockInput}
                        onChange={(e) => setCustomBlockInput(e.target.value)}
                        placeholder="Add word..."
                        className="flex-1 bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        className="bg-emerald-500 text-zinc-950 font-semibold text-xs px-3 rounded-lg cursor-pointer"
                      >
                        Add
                      </button>
                    </form>
                    <div className="flex flex-wrap gap-1.5">
                      {settings.customBlocklist.map((w) => (
                        <span
                          key={w}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 text-xs"
                        >
                          {w}
                          <button
                            onClick={() =>
                              updateSettings({
                                customBlocklist: settings.customBlocklist.filter((x) => x !== w),
                              })
                            }
                            className="cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white/[0.03] border border-white/6 rounded-2xl p-4">
                    <h3 className="text-sm font-semibold mb-2">Safe Allowlist</h3>
                    <p className="text-[11px] text-zinc-500 mb-3">
                      Prevent false positives on these words.
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const w = customAllowInput.trim().toLowerCase();
                        if (!w || settings.customAllowlist.includes(w)) return;
                        updateSettings({ customAllowlist: [...settings.customAllowlist, w] });
                        setCustomAllowInput('');
                      }}
                      className="flex gap-1.5 mb-3"
                    >
                      <input
                        value={customAllowInput}
                        onChange={(e) => setCustomAllowInput(e.target.value)}
                        placeholder="Add word..."
                        className="flex-1 bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        className="bg-white/15 text-white font-semibold text-xs px-3 rounded-lg cursor-pointer"
                      >
                        Add
                      </button>
                    </form>
                    <div className="flex flex-wrap gap-1.5">
                      {settings.customAllowlist.map((w) => (
                        <span
                          key={w}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-xs"
                        >
                          {w}
                          <button
                            onClick={() =>
                              updateSettings({
                                customAllowlist: settings.customAllowlist.filter((x) => x !== w),
                              })
                            }
                            className="cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Bottom Persistent Music Player Bar */}
      <footer className="h-[88px] shrink-0 bg-[#0c0c0f]/95 backdrop-blur-xl border-t border-white/8 px-5 flex items-center justify-between gap-6">
        {/* Track Summary */}
        <div className="flex items-center gap-3 w-64 min-w-0">
          <div className="w-12 h-12 rounded-lg bg-zinc-800 overflow-hidden flex items-center justify-center shrink-0 border border-white/8">
            {currentSong?.artworkUrl ? (
              <img src={currentSong.artworkUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <FileAudio className="w-5 h-5 text-emerald-400" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">
              {currentSong?.title ?? 'No Track Loaded'}
            </p>
            <p className="text-xs text-zinc-400 truncate">
              {currentSong?.artist ?? 'Import a song to play'}
            </p>
          </div>
        </div>

        {/* Center Controls + Progress with Censor Marker Ticks */}
        <div className="flex-1 max-w-2xl flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => skipTrack(-1)}
              className="text-zinc-400 hover:text-white transition cursor-pointer"
              title="Previous"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => seekTo(currentTime - 10)}
              className="text-zinc-400 hover:text-white transition cursor-pointer"
              title="Rewind 10s"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 transition cursor-pointer shadow-lg"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-zinc-950" />
              ) : (
                <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
              )}
            </button>
            <button
              onClick={() => seekTo(currentTime + 10)}
              className="text-zinc-400 hover:text-white transition cursor-pointer"
              title="Forward 10s"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => skipTrack(1)}
              className="text-zinc-400 hover:text-white transition cursor-pointer"
              title="Next"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full flex items-center gap-2.5">
            <span className="text-[11px] font-mono text-zinc-400 w-9 text-right">
              {formatTime(currentTime)}
            </span>
            <div className="relative flex-1 h-4 flex items-center">
              <div className="w-full h-1 bg-zinc-700 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${
                    audioVersion === 'clean' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
                />
              </div>
              {/* Censor Marker Ticks */}
              {duration > 0 &&
                activeMarkersForSong.map((m) => (
                  <div
                    key={m.id}
                    className={`absolute top-1/2 -translate-y-1/2 w-1 h-2.5 rounded-full pointer-events-none ${
                      audioVersion === 'clean' ? 'bg-emerald-300' : 'bg-rose-400'
                    }`}
                    style={{ left: `${(m.start / duration) * 100}%` }}
                    title={`${m.start.toFixed(1)}s`}
                  />
                ))}
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.05}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="text-[11px] font-mono text-zinc-400 w-9">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right Controls: Speed + Version + Volume */}
        <div className="hidden md:flex items-center justify-end gap-3 w-72">
          <button
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(playbackRate) + 1) % SPEEDS.length];
              setPlaybackRate(next);
            }}
            className="text-xs font-mono px-2 py-1 rounded-md bg-white/6 hover:bg-white/12 text-zinc-300 cursor-pointer"
            title="Playback speed"
          >
            {playbackRate}x
          </button>

          <button
            onClick={() => setAudioVersion((v) => (v === 'clean' ? 'original' : 'clean'))}
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition cursor-pointer ${
              audioVersion === 'clean'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
            }`}
          >
            {audioVersion === 'clean' ? 'Clean' : 'Orig'}
          </button>

          <button
            onClick={() => setIsMuted((m) => !m)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={isMuted ? 0 : volume}
            onChange={(e) => {
              setIsMuted(false);
              setVolume(Number(e.target.value));
            }}
            className="w-20 accent-emerald-400"
          />
        </div>
      </footer>

      {/* MODAL: Add / Edit Lyrics */}
      {showLyricsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121216] border border-white/10 rounded-2xl w-full max-w-xl p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold">Add or Edit Song Lyrics</h3>
              <button
                onClick={() => setShowLyricsModal(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 mb-3">
              Paste plain lyrics or timestamped <code className="text-zinc-200">.LRC</code> format. Word-level timestamps and profanity censorship will be generated automatically.
            </p>
            <textarea
              value={lyricsDraft}
              onChange={(e) => setLyricsDraft(e.target.value)}
              rows={9}
              placeholder={`[00:01.00] First line of the song...\n[00:04.50] Second line of the song...`}
              className="w-full bg-zinc-900 border border-white/10 rounded-xl p-3 text-sm font-mono outline-none focus:border-emerald-500 resize-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setShowLyricsModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-white/8 hover:bg-white/14 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveLyrics}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                Sync & Auto-Censor Audio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add Manual Censor Marker */}
      {showMarkerModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAddManualMarker}
            className="bg-[#121216] border border-white/10 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Add Manual Censor Marker</h3>
              <button
                type="button"
                onClick={() => setShowMarkerModal(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="text-xs text-zinc-400 block mb-1">Word / Label</label>
              <input
                value={newMarkerWord}
                onChange={(e) => setNewMarkerWord(e.target.value)}
                placeholder="e.g. explicit"
                className="w-full bg-zinc-900 border border-white/10 rounded-xl px-3 py-2 text-sm outline-none focus:border-emerald-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">Start (sec)</label>
                <input
                  type="number"
                  step="0.01"
                  value={newMarkerStart}
                  onChange={(e) => setNewMarkerStart(e.target.value)}
                  className="w-full bg-zinc-900 border border-white/10 rounded-xl px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400 block mb-1">End (sec)</label>
                <input
                  type="number"
                  step="0.01"
                  value={newMarkerEnd}
                  onChange={(e) => setNewMarkerEnd(e.target.value)}
                  className="w-full bg-zinc-900 border border-white/10 rounded-xl px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMarkerModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-white/8 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 text-zinc-950 cursor-pointer"
              >
                Add & Re-process
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 right-6 z-50 bg-zinc-900/95 border border-emerald-500/30 text-zinc-100 text-xs font-medium px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
