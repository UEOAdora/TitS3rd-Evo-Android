import {crc32, deflateSync} from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuf.copy(out, 4);
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length)) >>> 0;
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function makeIhdr(width, height, bitDepth, colorType) {
  check(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0, '无效的 PNG 宽高');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  return makeChunk('IHDR', ihdr);
}

export function encodePngRgba(width, height, rgba) {
  check(rgba.length === width * height * 4, 'RGBA 像素缓冲区长度与宽高不匹配');
  const stride = width * 4;
  const raw = Buffer.allocUnsafe(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + stride);
    raw[rowOff] = 0; // filter: None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }
  const idat = makeChunk('IDAT', deflateSync(raw));
  const iend = makeChunk('IEND', Buffer.alloc(0));
  return Buffer.concat([PNG_SIG, makeIhdr(width, height, 8, 6), idat, iend]);
}

// paletteColors: array of uint32 where each entry is 0xAABBGGRR (BGRA in LE: [b, g, r, a] as used by Cradle)
// or 0xAABBGGRR/RGBA controlled by options.order ('bgra' | 'rgba', default 'bgra').
export function encodePngIndexed(width, height, paletteColors, indices, {order = 'bgra'} = {}) {
  check(paletteColors.length >= 1 && paletteColors.length <= 256, 'PNG 调色板颜色数必须在 1..256 之间');
  check(indices.length === width * height, '索引像素长度与宽高不匹配');
  const plte = Buffer.allocUnsafe(paletteColors.length * 3);
  const trns = Buffer.allocUnsafe(paletteColors.length);
  let hasAlpha = false;
  for (let i = 0; i < paletteColors.length; i++) {
    const c = paletteColors[i] >>> 0;
    const c0 = c & 0xff;
    const c1 = (c >>> 8) & 0xff;
    const c2 = (c >>> 16) & 0xff;
    const a = (c >>> 24) & 0xff;
    const r = order === 'bgra' ? c2 : c0;
    const g = c1;
    const b = order === 'bgra' ? c0 : c2;
    plte[i * 3] = r;
    plte[i * 3 + 1] = g;
    plte[i * 3 + 2] = b;
    trns[i] = a;
    if (a !== 0xff) hasAlpha = true;
  }

  const raw = Buffer.allocUnsafe(height * (1 + width));
  const idxBuf = Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width);
    raw[rowOff] = 0;
    idxBuf.copy(raw, rowOff + 1, y * width, (y + 1) * width);
  }

  const chunks = [PNG_SIG, makeIhdr(width, height, 8, 3), makeChunk('PLTE', plte)];
  if (hasAlpha) chunks.push(makeChunk('tRNS', trns));
  chunks.push(makeChunk('IDAT', deflateSync(raw)), makeChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

export function decodePngHeader(buf) {
  check(buf.length >= 33 && buf.subarray(0, 8).equals(PNG_SIG), '不是有效的 PNG 文件');
  check(buf.toString('ascii', 12, 16) === 'IHDR', 'PNG 缺少首块 IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
  };
}
