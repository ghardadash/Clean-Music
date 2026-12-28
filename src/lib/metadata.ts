export interface ExtractedMetadata {
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  embeddedLyrics?: string; // Plain text or LRC formatted lyrics extracted from USLT/SYLT
}

function parseFilename(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const dashSplit = base.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(' - ').trim(),
    };
  }
  return { artist: 'Unknown Artist', title: base || 'Untitled Track' };
}

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 1 || encoding === 2) {
      return new TextDecoder(encoding === 1 ? 'utf-16' : 'utf-16be').decode(payload).replace(/\0/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(payload).replace(/\0/g, '').trim();
    }
    return new TextDecoder('iso-8859-1').decode(payload).replace(/\0/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(payload).replace(/\0/g, '').trim();
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, isUtf16: boolean): number {
  if (isUtf16) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return -1;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) return i;
  }
  return -1;
}

function decodePayload(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 1) return new TextDecoder('utf-16').decode(bytes).replace(/\0/g, '').trim();
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes).replace(/\0/g, '').trim();
    if (encoding === 3) return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
    return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
  }
}

function formatMsToLrc(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((totalSec - Math.floor(totalSec)) * 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}]`;
}

function decodeUsltFrame(frameBytes: Uint8Array): string {
  // Format: [encoding(1)] [lang(3)] [description(null-terminated)] [lyrics text]
  if (frameBytes.length <= 4) return '';
  const encoding = frameBytes[0];
  const isUtf16 = encoding === 1 || encoding === 2;
  const descEnd = findNullTerminator(frameBytes, 4, isUtf16);
  if (descEnd === -1) return '';
  const textStart = descEnd + (isUtf16 ? 2 : 1);
  if (textStart >= frameBytes.length) return '';
  return decodePayload(frameBytes.slice(textStart), encoding);
}

function decodeSyltFrame(frameBytes: Uint8Array): string {
  // Format: [encoding(1)] [lang(3)] [timestampFormat(1)] [contentType(1)] [description(null-term)]
  // Repeated: [text(null-term)] [timestamp(4 bytes big-endian)]
  if (frameBytes.length <= 6) return '';
  const encoding = frameBytes[0];
  const timestampFormat = frameBytes[4]; // 2 = milliseconds
  const isUtf16 = encoding === 1 || encoding === 2;
  const descEnd = findNullTerminator(frameBytes, 6, isUtf16);
  if (descEnd === -1) return '';

  let pos = descEnd + (isUtf16 ? 2 : 1);
  const lines: string[] = [];

  while (pos < frameBytes.length) {
    const textEnd = findNullTerminator(frameBytes, pos, isUtf16);
    if (textEnd === -1) break;
    const textBytes = frameBytes.slice(pos, textEnd);
    const termLen = isUtf16 ? 2 : 1;
    const tsPos = textEnd + termLen;
    if (tsPos + 4 > frameBytes.length) break;

    const tsView = new DataView(frameBytes.buffer, frameBytes.byteOffset + tsPos, 4);
    const tsVal = tsView.getUint32(0, false);
    const lineText = decodePayload(textBytes, encoding);

    if (lineText && timestampFormat === 2) {
      lines.push(`${formatMsToLrc(tsVal)} ${lineText}`);
    } else if (lineText) {
      lines.push(lineText);
    }

    pos = tsPos + 4;
  }

  return lines.join('\n');
}

function uint8ToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/**
 * Parses FLAC metadata blocks (fLaC header):
 * - Block type 4 (VORBIS_COMMENT): TITLE, ARTIST, ALBUM, LYRICS, UNSYNCEDLYRICS, SYNCEDLYRICS
 * - Block type 6 (PICTURE): embedded album artwork
 */
async function parseFlacMetadata(file: File, result: ExtractedMetadata): Promise<ExtractedMetadata> {
  const maxRead = Math.min(file.size, 16 * 1024 * 1024);
  const buf = await file.slice(0, maxRead).arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder('utf-8');

  let offset = 4; // skip 'fLaC'

  while (offset + 4 <= view.byteLength) {
    const header = view.getUint8(offset);
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen =
      (view.getUint8(offset + 1) << 16) |
      (view.getUint8(offset + 2) << 8) |
      view.getUint8(offset + 3);
    offset += 4;

    if (offset + blockLen > view.byteLength) break;

    if (blockType === 4) {
      // VORBIS_COMMENT (little-endian uint32 lengths)
      let pos = offset;
      if (pos + 4 <= offset + blockLen) {
        const vendorLen = view.getUint32(pos, true);
        pos += 4 + vendorLen;
      }
      if (pos + 4 <= offset + blockLen) {
        const count = view.getUint32(pos, true);
        pos += 4;
        for (let i = 0; i < count && pos + 4 <= offset + blockLen; i++) {
          const commentLen = view.getUint32(pos, true);
          pos += 4;
          if (pos + commentLen > offset + blockLen) break;
          const entry = decoder.decode(bytes.subarray(pos, pos + commentLen));
          pos += commentLen;
          const eq = entry.indexOf('=');
          if (eq === -1) continue;
          const key = entry.slice(0, eq).trim().toUpperCase();
          const val = entry.slice(eq + 1).trim();
          if (!val) continue;

          if (key === 'TITLE') result.title = val;
          else if (key === 'ARTIST' || key === 'ALBUMARTIST') {
            if (key === 'ARTIST' || result.artist === 'Unknown Artist') result.artist = val;
          } else if (key === 'ALBUM') result.album = val;
          else if (key === 'SYNCEDLYRICS' || key === 'SYNCHRONIZEDLYRICS') {
            result.embeddedLyrics = val;
          } else if ((key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'USLT') && !result.embeddedLyrics) {
            result.embeddedLyrics = val;
          }
        }
      }
    } else if (blockType === 6 && !result.artworkUrl) {
      // PICTURE block (big-endian uint32 lengths)
      let pos = offset;
      if (pos + 8 <= offset + blockLen) {
        pos += 4; // skip picture type
        const mimeLen = view.getUint32(pos, false);
        pos += 4;
        if (pos + mimeLen <= offset + blockLen) {
          const mime = decoder.decode(bytes.subarray(pos, pos + mimeLen)) || 'image/jpeg';
          pos += mimeLen;
          if (pos + 4 <= offset + blockLen) {
            const descLen = view.getUint32(pos, false);
            pos += 4 + descLen + 16; // skip width, height, depth, colors
            if (pos + 4 <= offset + blockLen) {
              const dataLen = view.getUint32(pos, false);
              pos += 4;
              if (dataLen > 0 && pos + dataLen <= offset + blockLen) {
                result.artworkUrl = uint8ToDataUrl(bytes.subarray(pos, pos + dataLen), mime);
              }
            }
          }
        }
      }
    }

    offset += blockLen;
    if (isLast) break;
  }

  return result;
}

/**
 * Lightweight local metadata parser supporting:
 * - MP3 (ID3v2: TIT2, TPE1, TALB, APIC, SYLT, USLT)
 * - FLAC (Vorbis Comments: TITLE, ARTIST, ALBUM, LYRICS, UNSYNCEDLYRICS, SYNCEDLYRICS + PICTURE)
 * Falls back cleanly to filename metadata for other formats.
 */
export async function extractAudioMetadata(file: File): Promise<ExtractedMetadata> {
  const fallback = parseFilename(file.name);
  const result: ExtractedMetadata = {
    title: fallback.title,
    artist: fallback.artist,
    album: 'Single',
  };

  try {
    const prefixBuf = await file.slice(0, Math.min(file.size, 10)).arrayBuffer();
    const prefixView = new DataView(prefixBuf);
    if (prefixView.byteLength < 4) return result;

    // Check for FLAC ('fLaC')
    if (
      prefixView.getUint8(0) === 0x66 && // 'f'
      prefixView.getUint8(1) === 0x4c && // 'L'
      prefixView.getUint8(2) === 0x61 && // 'a'
      prefixView.getUint8(3) === 0x43    // 'C'
    ) {
      return await parseFlacMetadata(file, result);
    }

    // Check for ID3v2 ('ID3')
    if (
      prefixView.byteLength < 10 ||
      prefixView.getUint8(0) !== 0x49 || // 'I'
      prefixView.getUint8(1) !== 0x44 || // 'D'
      prefixView.getUint8(2) !== 0x33    // '3'
    ) {
      return result;
    }

    const version = prefixView.getUint8(3);
    const tagSize = readSynchsafeInt(prefixView, 6);
    const readLen = Math.min(file.size, 10 + tagSize, 16 * 1024 * 1024);
    const headerBuf = await file.slice(0, readLen).arrayBuffer();
    const view = new DataView(headerBuf);
    const maxOffset = Math.min(view.byteLength, 10 + tagSize);
    let offset = 10;

    while (offset + 10 <= maxOffset) {
      const id = String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
      );
      if (!/^[A-Z0-9]{4}$/.test(id)) break;

      const frameSize =
        version === 4 ? readSynchsafeInt(view, offset + 4) : view.getUint32(offset + 4, false);
      if (frameSize <= 0 || offset + 10 + frameSize > maxOffset) break;

      const frameBytes = new Uint8Array(headerBuf, offset + 10, frameSize);

      if (id === 'TIT2') {
        const val = decodeTextFrame(frameBytes);
        if (val) result.title = val;
      } else if (id === 'TPE1') {
        const val = decodeTextFrame(frameBytes);
        if (val) result.artist = val;
      } else if (id === 'TALB') {
        const val = decodeTextFrame(frameBytes);
        if (val) result.album = val;
      } else if (id === 'SYLT') {
        const val = decodeSyltFrame(frameBytes);
        if (val) result.embeddedLyrics = val;
      } else if (id === 'USLT' && !result.embeddedLyrics) {
        const val = decodeUsltFrame(frameBytes);
        if (val) result.embeddedLyrics = val;
      } else if (id === 'APIC') {
        // Embedded album artwork
        let idx = 1; // skip encoding byte
        let mimeEnd = idx;
        while (mimeEnd < frameBytes.length && frameBytes[mimeEnd] !== 0) mimeEnd++;
        const mime = new TextDecoder('ascii').decode(frameBytes.slice(idx, mimeEnd)) || 'image/jpeg';
        idx = mimeEnd + 2; // skip null + picture type
        while (idx < frameBytes.length && frameBytes[idx] !== 0) idx++;
        idx++; // skip description null terminator
        if (idx < frameBytes.length) {
          result.artworkUrl = uint8ToDataUrl(frameBytes.slice(idx), mime);
        }
      }

      offset += 10 + frameSize;
    }
  } catch {
    // Fallback cleanly to filename metadata
  }

  return result;
}
