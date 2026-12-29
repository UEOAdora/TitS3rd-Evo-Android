import {inspectItpHeader, itpToPng, parseItp} from './itp.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const FRAME_SLOTS = 128;

// Parse Falcom sprite sheet / character frame container (V101 or V102 .itc).
export function parseItc(buf, {decodeFrames = false} = {}) {
  // Minimum header: 4 (magic) + 128 * (8 slice + 2 unk + 16 f32) = 4 + 3328 = 3332 (0x0D04)
  check(buf.length >= 0x0d04, 'ITC 文件过短');
  const magic = buf.toString('ascii', 0, 4);
  check(magic === 'V101' || magic === 'V102', `未识别的 ITC 版本头: ${magic}`);
  const hasSharedPalette = magic === 'V102';

  const rawSlots = new Array(FRAME_SLOTS);
  let pos = 4;
  for (let i = 0; i < FRAME_SLOTS; i++) {
    const offset = buf.readUInt32LE(pos);
    const length = buf.readUInt32LE(pos + 4);
    pos += 8;
    if (offset !== 0 || length !== 0) {
      check(offset >= 0x0d04 && offset + length <= buf.length, `ITC 帧数据越界 #${i}: ${offset}+${length}`);
    }
    rawSlots[i] = {index: i, offset, length, empty: offset === 0 && length === 0};
  }

  const unknowns = new Uint16Array(FRAME_SLOTS);
  for (let i = 0; i < FRAME_SLOTS; i++) {
    unknowns[i] = buf.readUInt16LE(pos);
    pos += 2;
  }

  const offsetX = new Float32Array(FRAME_SLOTS);
  const offsetY = new Float32Array(FRAME_SLOTS);
  const scaleX = new Float32Array(FRAME_SLOTS);
  const scaleY = new Float32Array(FRAME_SLOTS);
  for (let i = 0; i < FRAME_SLOTS; i++) {
    offsetX[i] = buf.readFloatLE(pos);
    pos += 4;
  }
  for (let i = 0; i < FRAME_SLOTS; i++) {
    offsetY[i] = buf.readFloatLE(pos);
    pos += 4;
  }
  for (let i = 0; i < FRAME_SLOTS; i++) {
    scaleX[i] = buf.readFloatLE(pos);
    pos += 4;
  }
  for (let i = 0; i < FRAME_SLOTS; i++) {
    scaleY[i] = buf.readFloatLE(pos);
    pos += 4;
  }

  let sharedPalette = null;
  if (hasSharedPalette) {
    check(pos + 4 <= buf.length, 'ITC V102 缺少共享调色板长度');
    const palSize = buf.readUInt32LE(pos);
    pos += 4;
    check(palSize <= 1024 && pos + palSize * 4 <= buf.length, 'ITC V102 共享调色板越界');
    sharedPalette = new Uint32Array(palSize);
    for (let i = 0; i < palSize; i++) {
      sharedPalette[i] = buf.readUInt32LE(pos);
      pos += 4;
    }
  }

  const activeOffsets = rawSlots
    .filter(s => !s.empty)
    .map(s => s.offset)
    .sort((a, b) => a - b);

  const frames = [];
  for (let i = 0; i < FRAME_SLOTS; i++) {
    const s = rawSlots[i];
    if (s.empty) continue;
    const itpBytes = buf.subarray(s.offset, s.offset + s.length);
    const hdr = inspectItpHeader(itpBytes);
    const frame = {
      index: i,
      order: activeOffsets.indexOf(s.offset),
      offset: s.offset,
      byteLength: s.length,
      unknown: unknowns[i],
      offsetX: Number(offsetX[i].toFixed(6)),
      offsetY: Number(offsetY[i].toFixed(6)),
      scaleX: Number(scaleX[i].toFixed(6)),
      scaleY: Number(scaleY[i].toFixed(6)),
      width: hdr.width,
      height: hdr.height,
      itpHeader: hdr,
      itpBytes,
    };
    if (decodeFrames) {
      frame.itp = parseItp(itpBytes, {externalPalette: sharedPalette});
    }
    frames.push(frame);
  }

  return {
    magic,
    totalSlots: FRAME_SLOTS,
    activeFrames: frames.length,
    sharedPaletteSize: sharedPalette ? sharedPalette.length : null,
    sharedPalette,
    frames,
  };
}

export function renderItcFramesToPng(itc) {
  return itc.frames.map(f => {
    const parsed = f.itp || parseItp(f.itpBytes, {externalPalette: itc.sharedPalette});
    return {
      index: f.index,
      order: f.order,
      width: parsed.width,
      height: parsed.height,
      offsetX: f.offsetX,
      offsetY: f.offsetY,
      scaleX: f.scaleX,
      scaleY: f.scaleY,
      unknown: f.unknown,
      png: itpToPng(parsed),
    };
  });
}
