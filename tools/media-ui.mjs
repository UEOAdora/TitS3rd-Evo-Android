import {decodeVfntBytes} from './vfnt-map.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function round4(n) {
  return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
}

const sjisDecoder = new TextDecoder('shift_jis', {fatal: false});

// Parse Sony ATRAC9 RIFF WAVE (.at9) header, duration, and sample-accurate loop points (smpl/fact chunks).
export function parseAt9Header(buf) {
  check(buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE', '非有效 AT9 RIFF WAVE 文件');
  let channels = 0;
  let sampleRate = 0;
  let avgBytesPerSec = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let formatTag = 0;
  let totalSamples = 0;
  let delaySamples = 0;
  let dataBytes = 0;
  let loopStartSample = null;
  let loopEndSample = null;
  let loopCount = 0;

  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const start = pos + 8;
    const end = Math.min(buf.length, start + size);

    if (id === 'fmt ' && end - start >= 16) {
      formatTag = buf.readUInt16LE(start);
      channels = buf.readUInt16LE(start + 2);
      sampleRate = buf.readUInt32LE(start + 4);
      avgBytesPerSec = buf.readUInt32LE(start + 8);
      blockAlign = buf.readUInt16LE(start + 12);
      bitsPerSample = buf.readUInt16LE(start + 14);
    } else if (id === 'fact' && end - start >= 4) {
      totalSamples = buf.readUInt32LE(start);
      if (end - start >= 8) delaySamples = buf.readUInt32LE(start + 4);
    } else if (id === 'smpl' && end - start >= 36) {
      loopCount = buf.readUInt32LE(start + 28);
      if (loopCount > 0 && end - start >= 36 + 24) {
        loopStartSample = buf.readUInt32LE(start + 36 + 8);
        loopEndSample = buf.readUInt32LE(start + 36 + 12);
      }
    } else if (id === 'data') {
      dataBytes = size;
      // Stop after data chunk unless trailing smpl exists (keep scanning if small remaining).
    }

    pos = start + size + (size & 1);
  }

  const durationSec = sampleRate > 0 && totalSamples > 0 ? round4(totalSamples / sampleRate) : 0;
  const hasLoop = loopStartSample !== null && loopEndSample !== null && loopEndSample > loopStartSample;
  return {
    format: 'sony-atrac9-wav',
    codec: formatTag === 0xfffe ? 'ATRAC9 (WAVEFORMATEXTENSIBLE)' : `0x${formatTag.toString(16)}`,
    channels,
    sampleRate,
    blockAlign,
    bitsPerSample,
    avgBytesPerSec,
    totalSamples,
    delaySamples,
    dataBytes,
    durationSec,
    hasLoop,
    loopStartSample,
    loopEndSample,
    loopStartSec: hasLoop && sampleRate > 0 ? round4(loopStartSample / sampleRate) : null,
    loopEndSec: hasLoop && sampleRate > 0 ? round4(loopEndSample / sampleRate) : null,
  };
}

// Parse PlayStation VAGp ADPCM sound effect (.vag) header and ADPCM block loop flags.
export function parseVagHeader(buf) {
  check(buf.length >= 48 && buf.toString('ascii', 0, 4) === 'VAGp', '非有效 VAGp 音频文件');
  const version = buf.readUInt32BE(4);
  const dataSize = buf.readUInt32BE(12);
  const sampleRate = buf.readUInt32BE(16);
  const nameRaw = buf.subarray(32, 48);
  const nul = nameRaw.indexOf(0);
  const internalName = nameRaw.subarray(0, nul >= 0 ? nul : 16).toString('ascii');

  // Each 16-byte Sony ADPCM block decodes 28 PCM samples.
  const blockCount = Math.floor(Math.min(dataSize, Math.max(0, buf.length - 48)) / 16);
  let loopStartBlock = null;
  let loopEndBlock = null;
  for (let b = 0; b < blockCount; b++) {
    const flag = buf[48 + b * 16 + 1];
    if (flag === 0x06 && loopStartBlock === null) loopStartBlock = b;
    if (flag === 0x03) {
      loopEndBlock = b;
      break;
    }
  }
  const totalSamples = blockCount * 28;
  const durationSec = sampleRate > 0 ? round4(totalSamples / sampleRate) : 0;
  const hasLoop = loopStartBlock !== null && loopEndBlock !== null && loopEndBlock >= loopStartBlock;
  return {
    format: 'ps-vagp-adpcm',
    version,
    internalName,
    sampleRate,
    dataSize,
    blockCount,
    totalSamples,
    durationSec,
    hasLoop,
    loopStartSample: hasLoop ? loopStartBlock * 28 : null,
    loopEndSample: hasLoop ? (loopEndBlock + 1) * 28 : null,
  };
}

// Parse ISO BMFF (.mp4) container boxes to extract video/audio codecs, dimensions, FPS, duration, and subtitle track check.
export function parseMp4Metadata(buf) {
  check(buf.length >= 16, 'MP4 文件过短');

  function iterBoxes(start, end) {
    const boxes = [];
    let p = start;
    while (p + 8 <= end) {
      let size = buf.readUInt32BE(p);
      const type = buf.toString('ascii', p + 4, p + 8);
      let hdrLen = 8;
      if (size === 1 && p + 16 <= end) {
        size = Number(buf.readBigUInt64BE(p + 8));
        hdrLen = 16;
      } else if (size === 0) {
        size = end - p;
      }
      if (size < hdrLen || p + size > end) break;
      boxes.push({type, start: p, dataStart: p + hdrLen, end: p + size, size});
      p += size;
    }
    return boxes;
  }

  const topBoxes = iterBoxes(0, buf.length);
  const ftyp = topBoxes.find(b => b.type === 'ftyp');
  const majorBrand = ftyp && ftyp.end - ftyp.dataStart >= 4 ? buf.toString('ascii', ftyp.dataStart, ftyp.dataStart + 4) : null;

  const moov = topBoxes.find(b => b.type === 'moov');
  let durationSec = 0;
  let timescale = 0;
  const tracks = [];

  if (moov) {
    const moovChildren = iterBoxes(moov.dataStart, moov.end);
    const mvhd = moovChildren.find(b => b.type === 'mvhd');
    if (mvhd && mvhd.end - mvhd.dataStart >= 24) {
      const ver = buf[mvhd.dataStart];
      if (ver === 1 && mvhd.end - mvhd.dataStart >= 32) {
        timescale = buf.readUInt32BE(mvhd.dataStart + 20);
        const dur = Number(buf.readBigUInt64BE(mvhd.dataStart + 24));
        durationSec = timescale > 0 ? round4(dur / timescale) : 0;
      } else {
        timescale = buf.readUInt32BE(mvhd.dataStart + 12);
        const dur = buf.readUInt32BE(mvhd.dataStart + 16);
        durationSec = timescale > 0 ? round4(dur / timescale) : 0;
      }
    }

    for (const trak of moovChildren.filter(b => b.type === 'trak')) {
      const tChildren = iterBoxes(trak.dataStart, trak.end);
      const tkhd = tChildren.find(b => b.type === 'tkhd');
      const mdia = tChildren.find(b => b.type === 'mdia');
      let trackId = 0;
      let width = 0;
      let height = 0;
      if (tkhd && tkhd.end - tkhd.dataStart >= 84) {
        const ver = buf[tkhd.dataStart];
        trackId = buf.readUInt32BE(tkhd.dataStart + (ver === 1 ? 20 : 12));
        const whOff = tkhd.dataStart + (ver === 1 ? 88 : 76);
        if (whOff + 8 <= tkhd.end) {
          width = Math.round(buf.readUInt32BE(whOff) / 65536);
          height = Math.round(buf.readUInt32BE(whOff + 4) / 65536);
        }
      }

      let handlerType = null;
      let mdTimescale = 0;
      let mdDurationSec = 0;
      let codec = null;
      let audioChannels = null;
      let audioSampleRate = null;
      let sampleCount = 0;
      let fps = null;

      if (mdia) {
        const mChildren = iterBoxes(mdia.dataStart, mdia.end);
        const mdhd = mChildren.find(b => b.type === 'mdhd');
        if (mdhd && mdhd.end - mdhd.dataStart >= 20) {
          const ver = buf[mdhd.dataStart];
          if (ver === 1 && mdhd.end - mdhd.dataStart >= 32) {
            mdTimescale = buf.readUInt32BE(mdhd.dataStart + 20);
            const dur = Number(buf.readBigUInt64BE(mdhd.dataStart + 24));
            mdDurationSec = mdTimescale > 0 ? round4(dur / mdTimescale) : 0;
          } else {
            mdTimescale = buf.readUInt32BE(mdhd.dataStart + 12);
            const dur = buf.readUInt32BE(mdhd.dataStart + 16);
            mdDurationSec = mdTimescale > 0 ? round4(dur / mdTimescale) : 0;
          }
        }
        const hdlr = mChildren.find(b => b.type === 'hdlr');
        if (hdlr && hdlr.end - hdlr.dataStart >= 12) {
          handlerType = buf.toString('ascii', hdlr.dataStart + 8, hdlr.dataStart + 12);
        }
        const minf = mChildren.find(b => b.type === 'minf');
        if (minf) {
          const stbl = iterBoxes(minf.dataStart, minf.end).find(b => b.type === 'stbl');
          if (stbl) {
            const stChildren = iterBoxes(stbl.dataStart, stbl.end);
            const stsd = stChildren.find(b => b.type === 'stsd');
            if (stsd && stsd.end - stsd.dataStart >= 16) {
              const entryStart = stsd.dataStart + 8;
              codec = buf.toString('ascii', entryStart + 4, entryStart + 8);
              if (handlerType === 'soun' && entryStart + 36 <= stsd.end) {
                audioChannels = buf.readUInt16BE(entryStart + 24);
                audioSampleRate = Math.round(buf.readUInt32BE(entryStart + 32) / 65536);
              }
            }
            const stts = stChildren.find(b => b.type === 'stts');
            if (stts && stts.end - stts.dataStart >= 8) {
              const entryCount = buf.readUInt32BE(stts.dataStart + 4);
              let totalSamples = 0;
              for (let i = 0; i < entryCount && stts.dataStart + 8 + (i + 1) * 8 <= stts.end; i++) {
                totalSamples += buf.readUInt32BE(stts.dataStart + 8 + i * 8);
              }
              sampleCount = totalSamples;
              if (handlerType === 'vide' && mdDurationSec > 0 && sampleCount > 0) {
                fps = round4(sampleCount / mdDurationSec);
              }
            }
          }
        }
      }

      tracks.push({
        trackId,
        handlerType,
        codec,
        ...(handlerType === 'vide' ? {width, height, fps, frameCount: sampleCount} : {}),
        ...(handlerType === 'soun' ? {channels: audioChannels, sampleRate: audioSampleRate} : {}),
        durationSec: mdDurationSec,
      });
    }
  }

  const hasSubtitleTrack = tracks.some(t => t.handlerType === 'sbtl' || t.handlerType === 'text' || t.handlerType === 'subt');
  return {
    format: 'iso-bmff-mp4',
    majorBrand,
    byteLength: buf.length,
    durationSec,
    tracks,
    hasSubtitleTrack,
    subtitleNote: hasSubtitleTrack
      ? 'Embedded MP4 subtitle track present.'
      : 'No embedded MP4 subtitle track; Evolution cutscenes render timed text via scenario scripts + msg/*.mbin (or burned-in video frames).',
  };
}

// Parse data0.psarc data_3rd/bgm/bgmtbl.txt (BGM track list / loop / volume config).
export function parseBgmTblTxt(buf) {
  const text = sjisDecoder.decode(buf);
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith(';')) continue;
    const cols = line.split(/[\t,\s]+/).filter(Boolean);
    entries.push({raw: line, columns: cols});
  }
  return {format: 'falcom-ed6-bgmtbl-txt', count: entries.length, entries};
}

// Parse data_3rd/minimap/_minimap.txt & _mmap._dt UI minimap placement config.
export function parseMinimapTxt(buf) {
  const text = sjisDecoder.decode(buf);
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    const cols = line.split(/[\t,\s]+/).filter(Boolean);
    entries.push({raw: line, columns: cols});
  }
  return {format: 'falcom-ed6-minimap-txt', count: entries.length, entries};
}

export function parseMinimapDt(buf) {
  // _mmap._dt: fixed-stride records linking map codes/IDs to minimap world bounds.
  const entries = [];
  const stride = buf.length % 32 === 0 ? 32 : buf.length % 28 === 0 ? 28 : buf.length % 24 === 0 ? 24 : 16;
  const count = Math.floor(buf.length / stride);
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    const u16s = [];
    for (let k = 0; k + 2 <= stride; k += 2) u16s.push(buf.readUInt16LE(o + k));
    entries.push({index: i, rawU16: u16s});
  }
  return {format: 'falcom-ed6-minimap-dt', byteLength: buf.length, inferredStride: stride, count, entries};
}

// Parse VFNT-encoded data_3rd/text/psele.txt (party member selection menu UI descriptions).
export function parsePseleTxt(buf) {
  const lines = [];
  let start = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === 0x0a) {
      let end = i;
      if (end > start && buf[end - 1] === 0x0d) end--;
      if (end > start) {
        const text = decodeVfntBytes(buf.subarray(start, end));
        if (text.trim()) lines.push(text);
      }
      start = i + 1;
    }
  }
  return {format: 'falcom-ed6-psele-txt', count: lines.length, lines};
}

// Parse data_3rd/visual/dt24.txt (visual CG / UI image index).
export function parseVisualDt24(buf) {
  const text = sjisDecoder.decode(buf);
  const items = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    items.push(line);
  }
  return {format: 'falcom-ed6-visual-dt24', count: items.length, items};
}

// Parse t_face._dt (2000 x u32 portrait FileIds).
export function parseTFace(buf) {
  const items = [];
  for (let o = 0; o + 4 <= buf.length; o += 4) {
    const fileId = buf.readUInt32LE(o);
    if (fileId !== 0 && fileId !== 0xffffffff) {
      items.push({faceId: o / 4, fileId, fileIdHex: `0x${fileId.toString(16).padStart(6, '0')}`});
    }
  }
  return {format: 'falcom-ed6-t_face', totalSlots: Math.floor(buf.length / 4), activeCount: items.length, items};
}

// Parse t_chrpos._dt (character 3D/UI offset table, 16B records).
export function parseTChrpos(buf) {
  const items = [];
  for (let o = 0; o + 16 <= buf.length; o += 16) {
    const fileId = buf.readUInt32LE(o);
    items.push({
      index: o / 16,
      fileId,
      fileIdHex: `0x${fileId.toString(16).padStart(6, '0')}`,
      offset: [buf.readInt16LE(o + 4), buf.readInt16LE(o + 6), buf.readInt16LE(o + 8)],
      extraI16: [buf.readInt16LE(o + 10), buf.readInt16LE(o + 12), buf.readInt16LE(o + 14)],
    });
  }
  return {format: 'falcom-ed6-t_chrpos', count: items.length, items};
}

// Parse t_kage._dt (character shadow config table).
export function parseTKage(buf) {
  const items = [];
  for (let o = 0; o + 8 <= buf.length; o += 8) {
    const fileId = buf.readUInt32LE(o);
    items.push({
      index: o / 8,
      fileId,
      fileIdHex: `0x${fileId.toString(16).padStart(6, '0')}`,
      shadowType: buf.readUInt16LE(o + 4),
      flags: buf.readUInt16LE(o + 6),
    });
  }
  return {format: 'falcom-ed6-t_kage', count: items.length, items};
}
