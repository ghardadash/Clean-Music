import { CensorMarker, CensorSettings } from '../types';

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM WAV Blob.
 * Preserves original sample rate and channel count.
 */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataLength = buffer.length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF header
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');

  // fmt chunk
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // Audio format: PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data chunk
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  // Interleave channels
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Decodes an audio Blob/File into an AudioBuffer using Web Audio API.
 */
export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    await ctx.close();
  }
}

/**
 * Actually modifies the audio PCM samples at the exact marker timestamps.
 * Returns a clean lossless WAV Blob with the rest of the song completely untouched.
 */
export async function processCleanAudio(
  originalBlob: Blob,
  markers: CensorMarker[],
  settings: CensorSettings,
  onProgress?: (pct: number) => void
): Promise<{ cleanBlob: Blob; duration: number; censoredCount: number }> {
  onProgress?.(10);
  const buffer = await decodeAudioBlob(originalBlob);
  onProgress?.(40);

  const sampleRate = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const totalSamples = buffer.length;

  const activeMarkers = markers.filter((m) => m.enabled && m.end > m.start);
  const padSec = Math.max(0, settings.paddingMs) / 1000;
  const fadeSamples = Math.max(1, Math.round((Math.max(4, settings.fadeMs) / 1000) * sampleRate));

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(new Float32Array(buffer.getChannelData(ch)));
  }

  for (let mIdx = 0; mIdx < activeMarkers.length; mIdx++) {
    const marker = activeMarkers[mIdx];
    const startSample = Math.max(0, Math.floor((marker.start - padSec) * sampleRate));
    const endSample = Math.min(totalSamples - 1, Math.ceil((marker.end + padSec) * sampleRate));
    const regionLen = endSample - startSample;
    if (regionLen <= 0) continue;

    const effectiveFade = Math.min(fadeSamples, Math.floor(regionLen / 3));

    for (let i = startSample; i <= endSample; i++) {
      const rel = i - startSample;
      // Cosine envelope: 0 at edges, 1 in the center of the censored word
      let env = 1;
      if (effectiveFade > 0) {
        if (rel < effectiveFade) {
          env = 0.5 * (1 - Math.cos((Math.PI * rel) / effectiveFade));
        } else if (rel > regionLen - effectiveFade) {
          const tail = regionLen - rel;
          env = 0.5 * (1 - Math.cos((Math.PI * tail) / effectiveFade));
        }
      }

      if (settings.mode === 'silence') {
        const gain = 1 - env;
        for (let ch = 0; ch < numChannels; ch++) {
          channels[ch][i] *= gain;
        }
      } else if (settings.mode === 'beep') {
        const t = i / sampleRate;
        const beepSample = Math.sin(2 * Math.PI * settings.beepFrequency * t) * settings.beepVolume;
        const dryGain = 1 - env;
        for (let ch = 0; ch < numChannels; ch++) {
          channels[ch][i] = channels[ch][i] * dryGain + beepSample * env;
        }
      } else {
        // Instrumental masking:
        // Stereo Mid/Side vocal suppression keeps side instrumental info (L - R)
        // while strongly attenuating the center-panned vocal (mid = (L + R)/2).
        if (numChannels >= 2) {
          const left = channels[0][i];
          const right = channels[1][i];
          const side = (left - right) * 0.85;
          const mid = (left + right) * 0.5 * 0.14; // keep gentle low-energy bed
          const maskedL = mid + side;
          const maskedR = mid - side;
          channels[0][i] = left * (1 - env) + maskedL * env;
          channels[1][i] = right * (1 - env) + maskedR * env;
        } else {
          // Mono fallback: gentle ducking so groove isn't harsh
          channels[0][i] *= 1 - env * 0.88;
        }
      }
    }

    onProgress?.(40 + Math.round(((mIdx + 1) / Math.max(1, activeMarkers.length)) * 40));
  }

  // Write modified channels into a new AudioBuffer
  const outCtx = new OfflineAudioContext(numChannels, totalSamples, sampleRate);
  const outBuffer = outCtx.createBuffer(numChannels, totalSamples, sampleRate);
  for (let ch = 0; ch < numChannels; ch++) {
    outBuffer.copyToChannel(channels[ch] as Float32Array<ArrayBuffer>, ch);
  }

  onProgress?.(90);
  const cleanBlob = audioBufferToWavBlob(outBuffer);
  onProgress?.(100);

  return {
    cleanBlob,
    duration: buffer.duration,
    censoredCount: activeMarkers.length,
  };
}

/**
 * Generates a real playable stereo WAV demo track (28s) with a warm beat,
 * bassline, chord pad, and center-panned melodic vocal cues so users can test
 * Clean vs Original switching, Silence, Beep, and Instrumental Masking right away.
 */
export function createDemoSongBlob(durationSec = 28): Blob {
  const sampleRate = 44100;
  const numChannels = 2;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const bpm = 96;
  const beatDur = 60 / bpm;

  // Chord progression (Am - F - C - G)
  const chords = [
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [130.81, 196.0, 261.63],
    [196.0, 246.94, 293.66],
  ];

  // Center-panned "vocal" cue bursts timed to our demo explicit words
  const vocalCues = [
    { start: 3.1, end: 3.7, freq: 392 },
    { start: 6.4, end: 7.0, freq: 440 },
    { start: 10.6, end: 11.2, freq: 349.23 },
    { start: 14.5, end: 15.1, freq: 493.88 },
    { start: 18.7, end: 19.3, freq: 392 },
    { start: 22.8, end: 23.4, freq: 440 },
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatDur) / beatDur;
    const beatIndex = Math.floor(t / beatDur);
    const barIndex = Math.floor(beatIndex / 4) % chords.length;
    const chord = chords[barIndex];

    // Warm stereo pad (wide L/R detune so instrumental masking preserves it clearly!)
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      padL += Math.sin(2 * Math.PI * (f * 0.997) * t) * 0.06;
      padR += Math.sin(2 * Math.PI * (f * 1.003) * t) * 0.06;
    }

    // Soft bass pulse
    const bassFreq = chord[0] * 0.5;
    const bassEnv = Math.exp(-beatPos * 3.5);
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * 0.16;

    // Kick drum on beats 0 and 2
    let kick = 0;
    if (beatIndex % 2 === 0 && beatPos < 0.35) {
      const kEnv = Math.exp(-beatPos * 14);
      const kFreq = 52 + 95 * Math.exp(-beatPos * 22);
      kick = Math.sin(2 * Math.PI * kFreq * (t % beatDur)) * kEnv * 0.28;
    }

    // Crisp hi-hat tick on off-beats
    let hat = 0;
    if (beatPos > 0.48 && beatPos < 0.58) {
      const hEnv = Math.exp(-(beatPos - 0.48) * 55);
      hat = (Math.sin(i * 12.9898) * 43758.5453 % 1) * hEnv * 0.04;
    }

    // Center-panned simulated lead vocal cue (so M/S vocal suppression removes it cleanly)
    let vocal = 0;
    for (const cue of vocalCues) {
      if (t >= cue.start && t <= cue.end) {
        const local = (t - cue.start) / (cue.end - cue.start);
        const env = Math.sin(Math.PI * local);
        vocal =
          (Math.sin(2 * Math.PI * cue.freq * t) * 0.18 +
            Math.sin(2 * Math.PI * cue.freq * 2 * t) * 0.06) *
          env;
      }
    }

    // Master fade-in / fade-out
    let master = 1;
    if (t < 0.4) master = t / 0.4;
    if (t > durationSec - 1.2) master = Math.max(0, (durationSec - t) / 1.2);

    left[i] = Math.max(-0.98, Math.min(0.98, (padL + bass + kick + hat * 0.9 + vocal) * master));
    right[i] = Math.max(-0.98, Math.min(0.98, (padR + bass + kick + hat * 1.1 + vocal) * master));
  }

  // Encode directly to WAV Blob without needing AudioContext
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataLength = totalSamples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    view.setInt16(offset, left[i] < 0 ? left[i] * 0x8000 : left[i] * 0x7fff, true);
    offset += 2;
    view.setInt16(offset, right[i] < 0 ? right[i] * 0x8000 : right[i] * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
