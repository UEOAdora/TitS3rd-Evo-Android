import {freadp, freadpMulti} from './falcom-compress.mjs';
import {encodePngIndexed, encodePngRgba} from './png.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const MAGIC_ITP_V3 = 0xff505449; // "ITP\xff"
const MAGIC_PNG = 0x474e5089;
const MAGIC_DDS = 0x20534444;

const BFT = {
  Indexed1: 0,
  Indexed2: 1,
  Indexed3: 2,
  Argb16: 4,
  Argb32: 5,
  Bc1: 6,
  Bc2: 7,
  Bc3: 8,
  Bc7: 10,
};

const PBFT = {
  Indexed: 0,
  Argb16_1: 1,
  Argb16_2: 2,
  Argb16_3: 3,
  Argb32: 5,
  Compressed: 6,
};

const PFT = {
  Linear: 0,
  Pfp_1: 1, // 8x16 tile swizzle
  Pfp_2: 2, // 32x32 tile swizzle
  Pfp_3: 3, // Morton curve
  Pfp_4: 4, // PS4 tile
};

const CT = {
  None: 0,
  Bz_1: 1,
  Bz_2: 2,
  C77_1: 3,
  C77_2: 4,
};

const BFT_NAMES = {
  0: 'Indexed1',
  1: 'Indexed2',
  2: 'Indexed3/CCPI',
  4: 'Argb16',
  5: 'Argb32',
  6: 'BC1/DXT1',
  7: 'BC2/DXT3',
  8: 'BC3/DXT5',
  10: 'BC7',
};

const PFT_NAMES = {
  0: 'Linear',
  1: 'Swizzle8x16',
  2: 'Swizzle32x32',
  3: 'Morton',
  4: 'PS4Tile',
};

const CT_NAMES = {
  0: 'None',
  1: 'Bz1',
  2: 'Bz2',
  3: 'C77_1',
  4: 'C77_2',
};

class BufReader {
  constructor(buf, pos = 0) {
    this.buf = buf;
    this.pos = pos;
  }
  get remaining() {
    return this.buf.length - this.pos;
  }
  u8() {
    check(this.pos + 1 <= this.buf.length, 'ITP 读取 u8 越界');
    return this.buf[this.pos++];
  }
  u16() {
    check(this.pos + 2 <= this.buf.length, 'ITP 读取 u16 越界');
    const v = this.buf.readUInt16LE(this.pos);
    this.pos += 2;
    return v;
  }
  u32() {
    check(this.pos + 4 <= this.buf.length, 'ITP 读取 u32 越界');
    const v = this.buf.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }
  slice(n) {
    check(this.pos + n <= this.buf.length, `ITP 读取切片越界 (${n})`);
    const s = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return s;
  }
  cstr() {
    const nul = this.buf.indexOf(0, this.pos);
    check(nul >= this.pos, 'ITP 字符串缺少 NUL');
    const s = this.buf.toString('utf8', this.pos, nul);
    this.pos = nul + 1;
    return s;
  }
}

export function unswizzle(arr, height, width, ch, cw) {
  check(arr.length === width * height, 'unswizzle 元素数量不匹配');
  if (width % cw !== 0 || height % ch !== 0) {
    // Fallback if dimensions are smaller than tile size
    return arr;
  }
  const out = new arr.constructor(arr.length);
  const a = height / ch;
  const b = width / cw;
  let seq = 0;
  for (let i0 = 0; i0 < a; i0++) {
    for (let i1 = 0; i1 < b; i1++) {
      for (let i2 = 0; i2 < ch; i2++) {
        const dstRow = (i0 * ch + i2) * width + i1 * cw;
        for (let i3 = 0; i3 < cw; i3++) {
          out[dstRow + i3] = arr[seq++];
        }
      }
    }
  }
  return out;
}

function ctz(n) {
  return Math.clz32(n & -n) ^ 31;
}

export function unmorton(arr, height, width) {
  check(arr.length === width * height, 'unmorton 元素数量不匹配');
  check((width & (width - 1)) === 0 && (height & (height - 1)) === 0, 'unmorton 要求宽高为 2 的幂');
  const hBits = ctz(height);
  const wBits = ctz(width);
  const maxBits = Math.max(hBits, wBits);
  const out = new arr.constructor(arr.length);
  for (let seq = 0; seq < arr.length; seq++) {
    let a = seq;
    let y = 0;
    let x = 0;
    for (let b = 0; b < maxBits; b++) {
      if (b < hBits) {
        y |= (a & 1) << b;
        a >>>= 1;
      }
      if (b < wBits) {
        x |= (a & 1) << b;
        a >>>= 1;
      }
    }
    out[y * width + x] = arr[seq];
  }
  return out;
}

function doUnswizzle(arr, width, height, pixelFormat) {
  switch (pixelFormat) {
    case PFT.Linear:
      return arr;
    case PFT.Pfp_1:
      return unswizzle(arr, height, width, 8, 16);
    case PFT.Pfp_2:
      return unswizzle(arr, height, width, 32, 32);
    case PFT.Pfp_3:
      return unmorton(arr, height, width);
    case PFT.Pfp_4: {
      const m = unmorton(arr, (width * height) / 8, 8);
      return unswizzle(m, height, width, 8, 1);
    }
    default:
      throw new Error(`未知的像素排列格式: ${pixelFormat}`);
  }
}

function headToFlags(head) {
  switch (head) {
    case 999:
      return 0x108802;
    case 1000:
      return 0x108801;
    case 1001:
      return 0x110802;
    case 1002:
      return 0x110801;
    case 1003:
      return 0x110402;
    case 1004:
      return 0x110401;
    case 1005:
      return 0x210401;
    case 1006:
      return 0x400401;
    default:
      if ((head & 0x40000000) !== 0) return head >>> 0;
      throw new Error(`未识别的 ITP 文件头: 0x${(head >>> 0).toString(16)}`);
  }
}

function statusFromFlags(f) {
  const has = bit => (f & (1 << bit)) !== 0;
  const itpRevision = has(30) ? 2 : 1;
  let baseFormat, pixelBitFormat;
  if (has(0)) {
    if (has(20)) [baseFormat, pixelBitFormat] = [BFT.Indexed1, PBFT.Indexed];
    else if (has(21)) [baseFormat, pixelBitFormat] = [BFT.Indexed2, PBFT.Indexed];
    else if (has(22)) [baseFormat, pixelBitFormat] = [BFT.Indexed3, PBFT.Indexed];
    else throw new Error('ITP gen2 缺少索引格式标志');
  } else if (has(3)) [baseFormat, pixelBitFormat] = [BFT.Argb16, PBFT.Argb16_1];
  else if (has(1)) [baseFormat, pixelBitFormat] = [BFT.Argb16, PBFT.Argb16_2];
  else if (has(2)) [baseFormat, pixelBitFormat] = [BFT.Argb16, PBFT.Argb16_3];
  else if (has(4)) [baseFormat, pixelBitFormat] = [BFT.Argb32, PBFT.Argb32];
  else if (has(24)) [baseFormat, pixelBitFormat] = [BFT.Bc1, PBFT.Compressed];
  else if (has(25)) [baseFormat, pixelBitFormat] = [BFT.Bc2, PBFT.Compressed];
  else if (has(26)) [baseFormat, pixelBitFormat] = [BFT.Bc3, PBFT.Compressed];
  else throw new Error('ITP gen2 缺少基础颜色格式标志');

  const compression = has(15) ? CT.None : has(16) ? (has(17) ? CT.Bz_2 : CT.Bz_1) : CT.None;
  let pixelFormat;
  if (has(10)) pixelFormat = PFT.Pfp_1;
  else if (has(11)) pixelFormat = PFT.Linear;
  else if (has(12)) pixelFormat = PFT.Pfp_2;
  else if (has(13)) pixelFormat = PFT.Pfp_3;
  else if (has(14)) pixelFormat = PFT.Pfp_4;
  else throw new Error('ITP gen2 缺少像素排列标志');

  const useAlpha = has(28) ? true : has(29) ? false : null;
  return {itpRevision, baseFormat, pixelBitFormat, compression, pixelFormat, useAlpha};
}

function readMaybeCompressed(reader, comp, expectedLen) {
  let out;
  if (comp === CT.None) {
    out = reader.slice(expectedLen);
  } else if (comp === CT.Bz_2) {
    const res = freadpMulti(reader.buf, reader.pos, expectedLen);
    reader.pos += res.bytesRead;
    out = res.data;
  } else {
    const res = freadp(reader.buf, reader.pos);
    reader.pos += res.bytesRead;
    out = res.data;
  }
  check(out.length === expectedLen, `ITP 解压尺寸不匹配: 期望 ${expectedLen}, 实际 ${out.length}`);
  return out;
}

// Returns { external: string|null, colors: Uint32Array|null } where colors are stored in Cradle BGRA u32LE ([b, g, r, a]).
function readIpal(reader, status, isExternal, palSize) {
  if (isExternal) {
    check(palSize === 0, '外部调色板大小必须为 0');
    return {external: reader.cstr(), colors: null};
  }
  const raw = readMaybeCompressed(reader, status.compression, palSize * 4);
  const colors = new Uint32Array(palSize);
  for (let i = 0; i < palSize; i++) {
    colors[i] = raw.readUInt32LE(i * 4);
  }
  if (status.baseFormat === BFT.Indexed2) {
    for (let i = 1; i < palSize; i++) {
      colors[i] = (colors[i] + colors[i - 1]) >>> 0;
    }
  }
  for (let i = 0; i < palSize; i++) {
    const c = colors[i];
    const r = c & 0xff;
    const g = (c >>> 8) & 0xff;
    const b = (c >>> 16) & 0xff;
    const a = (c >>> 24) & 0xff;
    colors[i] = (b | (g << 8) | (r << 16) | (a << 24)) >>> 0;
  }
  return {external: null, colors};
}

function decodeAFastMode2(buf, width, height) {
  const r = new BufReader(buf, 0);
  const nibbles = count => {
    const out = new Uint8Array(count);
    for (let i = 0; i < count / 2; i++) {
      const x = r.u8();
      out[2 * i] = x >>> 4;
      out[2 * i + 1] = x & 0x0f;
    }
    return out;
  };

  const numTiles = (height / 8) * (width / 16);
  const ncolors = nibbles(numTiles);
  let totalColors = 0;
  for (let i = 0; i < ncolors.length; i++) {
    if (ncolors[i] !== 0) ncolors[i] += 1;
    totalColors += ncolors[i];
  }

  const colorStream = r.slice(totalColors);
  let colorPos = 0;
  const mode = r.u8();
  const data = new Uint8Array(width * height);
  let outPos = 0;

  for (let t = 0; t < ncolors.length; t++) {
    const nc = ncolors[t];
    const chunk = new Uint8Array(128);
    if (nc !== 0) {
      const colors = colorStream.subarray(colorPos, colorPos + nc);
      colorPos += nc;
      if (mode === 0) {
        const nib = nibbles(128);
        for (let k = 0; k < 128; k++) chunk[k] = colors[nib[k]];
      } else if (mode === 1) {
        throw new Error('暂不支持的 AFastMode2 mode=1 子格式');
      } else {
        const sub = r.u8();
        check(sub === 1, `暂不支持的 AFastMode2 子格式 ${sub}`);
        let toggle = false;
        for (let j = 0; j < 16; j++) {
          let pos = 0;
          while (true) {
            const m = r.u8();
            if (m === 0xff) break;
            if (toggle) {
              chunk.fill(colors[j], pos, pos + m + 1);
              pos += 2;
            }
            pos += m;
            toggle = !toggle;
          }
        }
      }
    }
    data.set(chunk, outPos);
    outPos += 128;
  }

  check(colorPos === totalColors && r.remaining === 0, 'AFastMode2 数据流未对齐结束');
  return doUnswizzle(data, width, height, PFT.Pfp_1);
}

function readCcpiChunk(r, len) {
  const tiles = new Array(256);
  for (let i = 0; i < 256; i++) tiles[i] = [0, 0, 0, 0];
  const n = r.u8();
  for (let i = 0; i < n; i++) {
    const s = r.slice(4);
    tiles[i] = [s[0], s[1], s[2], s[3]];
  }
  const lim2 = Math.min(256, n * 2);
  for (let i = n; i < lim2; i++) {
    const [a, b, c, d] = tiles[i - n];
    tiles[i] = [b, a, d, c];
  }
  const lim4 = Math.min(256, n * 4);
  for (let i = n * 2; i < lim4; i++) {
    const [a, b, c, d] = tiles[i - n * 2];
    tiles[i] = [c, d, a, b];
  }

  const out = new Uint8Array(len);
  let pos = 0;
  let last = 0;
  while (pos < len) {
    const v = r.u8();
    if (v === 0xff) {
      const rep = r.u8();
      const t = tiles[last];
      for (let k = 0; k < rep; k++) {
        check(pos + 4 <= len, 'CCPI RLE 溢出');
        out[pos++] = t[0];
        out[pos++] = t[1];
        out[pos++] = t[2];
        out[pos++] = t[3];
      }
    } else {
      last = v;
      const t = tiles[last];
      check(pos + 4 <= len, 'CCPI 块溢出');
      out[pos++] = t[0];
      out[pos++] = t[1];
      out[pos++] = t[2];
      out[pos++] = t[3];
    }
  }
  return out;
}

function readCcpi(reader, status, headTag) {
  const dataSize = reader.u32();
  const magic = reader.slice(4).toString('ascii');
  check(magic === 'CCPI', 'ITP 1006 缺少 CCPI 标识');
  const ccpiVersion = reader.u16();
  const palSize = reader.u16();
  const cw = 1 << reader.u8();
  const ch = 1 << reader.u8();
  const width = reader.u16();
  const height = reader.u16();
  const flags = reader.u16();
  check(ccpiVersion === 6 || ccpiVersion === 7, `不支持的 CCPI 版本: ${ccpiVersion}`);

  const comp = (flags & 0x8000) !== 0 ? CT.Bz_1 : CT.None;
  const innerBuf = readMaybeCompressed(reader, comp, dataSize - 16);
  const inner = new BufReader(innerBuf, 0);
  const innerStatus = {...status, compression: CT.None};
  const pal = readIpal(inner, innerStatus, (flags & 0x0200) !== 0, palSize);

  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += ch) {
    for (let x = 0; x < width; x += cw) {
      const tw = Math.min(cw, width - x);
      const th = Math.min(ch, height - y);
      const tile = unswizzle(readCcpiChunk(inner, tw * th), th, tw, 2, 2);
      let k = 0;
      for (let yy = y; yy < y + th; yy++) {
        let rowOff = yy * width + x;
        for (let xx = 0; xx < tw; xx++) {
          pixels[rowOff + xx] = tile[k++];
        }
      }
    }
  }
  check(inner.remaining === 0, 'CCPI 内部像素流存在未消费尾部');

  return {
    headTag,
    ccpiVersion,
    width,
    height,
    status: {...status, compression: comp},
    kind: 'indexed',
    palette: pal,
    mipmaps: [{width, height, pixels}],
  };
}

function decodeArgb16Pixel(val, mode) {
  // Modes 1: ARGB4444, 2: ARGB1555 / RGB565, 3: RGBA5551
  let r, g, b, a;
  if (mode === PBFT.Argb16_1) {
    b = ((val & 0x0f) * 255) / 15;
    g = (((val >>> 4) & 0x0f) * 255) / 15;
    r = (((val >>> 8) & 0x0f) * 255) / 15;
    a = (((val >>> 12) & 0x0f) * 255) / 15;
  } else if (mode === PBFT.Argb16_2) {
    b = ((val & 0x1f) * 255) / 31;
    g = (((val >>> 5) & 0x3f) * 255) / 63;
    r = (((val >>> 11) & 0x1f) * 255) / 31;
    a = 255;
  } else {
    b = ((val & 0x1f) * 255) / 31;
    g = (((val >>> 5) & 0x1f) * 255) / 31;
    r = (((val >>> 10) & 0x1f) * 255) / 31;
    a = val & 0x8000 ? 255 : 0;
  }
  return [Math.round(r), Math.round(g), Math.round(b), Math.round(a)];
}

function decodeBc1Block(c0, c1, codeU32) {
  const rgb565 = v => [
    Math.round((((v >>> 11) & 31) * 255) / 31),
    Math.round((((v >>> 5) & 63) * 255) / 63),
    Math.round(((v & 31) * 255) / 31),
  ];
  const [r0, g0, b0] = rgb565(c0);
  const [r1, g1, b1] = rgb565(c1);
  const lut = [
    [r0, g0, b0, 255],
    [r1, g1, b1, 255],
    c0 > c1
      ? [Math.round((2 * r0 + r1) / 3), Math.round((2 * g0 + g1) / 3), Math.round((2 * b0 + b1) / 3), 255]
      : [Math.round((r0 + r1) / 2), Math.round((g0 + g1) / 2), Math.round((b0 + b1) / 2), 255],
    c0 > c1
      ? [Math.round((r0 + 2 * r1) / 3), Math.round((g0 + 2 * g1) / 3), Math.round((b0 + 2 * b1) / 3), 255]
      : [0, 0, 0, 0],
  ];
  const pixels = new Array(16);
  let bits = codeU32 >>> 0;
  for (let i = 0; i < 16; i++) {
    pixels[i] = lut[bits & 3];
    bits >>>= 2;
  }
  return pixels;
}

function readIdatMip(reader, status, width, height) {
  if (status.baseFormat === BFT.Indexed1) {
    const raw = readMaybeCompressed(reader, status.compression, width * height);
    const pixels = doUnswizzle(new Uint8Array(raw), width, height, status.pixelFormat);
    return {kind: 'indexed', width, height, pixels};
  }
  if (status.baseFormat === BFT.Indexed2) {
    const compUnpackedLen = reader.u32();
    const raw = readMaybeCompressed(reader, status.compression, compUnpackedLen);
    const pixels = decodeAFastMode2(raw, width, height);
    return {kind: 'indexed', width, height, pixels};
  }
  if (status.baseFormat === BFT.Argb32) {
    const raw = readMaybeCompressed(reader, status.compression, width * height * 4);
    const u32 = new Uint32Array(width * height);
    for (let i = 0; i < u32.length; i++) u32[i] = raw.readUInt32LE(i * 4);
    const unsw = doUnswizzle(u32, width, height, status.pixelFormat);
    const rgba = Buffer.allocUnsafe(width * height * 4);
    for (let i = 0; i < unsw.length; i++) {
      const c = unsw[i];
      rgba[i * 4] = (c >>> 16) & 0xff; // BGRA -> RGBA
      rgba[i * 4 + 1] = (c >>> 8) & 0xff;
      rgba[i * 4 + 2] = c & 0xff;
      rgba[i * 4 + 3] = (c >>> 24) & 0xff;
    }
    return {kind: 'rgba', width, height, rgba};
  }
  if (status.baseFormat === BFT.Argb16) {
    const raw = readMaybeCompressed(reader, status.compression, width * height * 2);
    const u16 = new Uint16Array(width * height);
    for (let i = 0; i < u16.length; i++) u16[i] = raw.readUInt16LE(i * 2);
    const unsw = doUnswizzle(u16, width, height, status.pixelFormat);
    const rgba = Buffer.allocUnsafe(width * height * 4);
    for (let i = 0; i < unsw.length; i++) {
      const [r, g, b, a] = decodeArgb16Pixel(unsw[i], status.pixelBitFormat);
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = a;
    }
    return {kind: 'rgba', width, height, rgba};
  }
  if (status.baseFormat === BFT.Bc1 || status.baseFormat === BFT.Bc2 || status.baseFormat === BFT.Bc3) {
    const bw = Math.max(1, width >>> 2);
    const bh = Math.max(1, height >>> 2);
    const blockBytes = status.baseFormat === BFT.Bc1 ? 8 : 16;
    const raw = readMaybeCompressed(reader, status.compression, bw * bh * blockBytes);
    const idxMap = doUnswizzle(
      Uint32Array.from({length: bw * bh}, (_, k) => k),
      bh,
      bw,
      status.pixelFormat
    );
    const rgba = Buffer.allocUnsafe(bw * 4 * bh * 4 * 4);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        const bOff = idxMap[by * bw + bx] * blockBytes;
        const cOff = status.baseFormat === BFT.Bc1 ? bOff : bOff + 8;
        const rgb16 = decodeBc1Block(raw.readUInt16LE(cOff), raw.readUInt16LE(cOff + 2), raw.readUInt32LE(cOff + 4));
        let alphas = null;
        if (status.baseFormat === BFT.Bc2) {
          alphas = new Uint8Array(16);
          for (let i = 0; i < 8; i++) {
            const ab = raw[bOff + i];
            alphas[2 * i] = (ab & 0x0f) * 17;
            alphas[2 * i + 1] = (ab >>> 4) * 17;
          }
        } else if (status.baseFormat === BFT.Bc3) {
          alphas = new Uint8Array(16);
          const a0 = raw[bOff];
          const a1 = raw[bOff + 1];
          const alut = [a0, a1, 0, 0, 0, 0, 0, 0];
          if (a0 > a1) {
            for (let k = 1; k <= 6; k++) alut[k + 1] = Math.round(((7 - k) * a0 + k * a1) / 7);
          } else {
            for (let k = 1; k <= 4; k++) alut[k + 1] = Math.round(((5 - k) * a0 + k * a1) / 5);
            alut[6] = 0;
            alut[7] = 255;
          }
          let abits = BigInt(raw.readUIntLE(bOff + 2, 6));
          for (let i = 0; i < 16; i++) {
            alphas[i] = alut[Number(abits & 7n)];
            abits >>= 3n;
          }
        }
        for (let py = 0; py < 4; py++) {
          for (let px = 0; px < 4; px++) {
            const p = ((by * 4 + py) * (bw * 4) + (bx * 4 + px)) * 4;
            const [r, g, b, a] = rgb16[py * 4 + px];
            rgba[p] = r;
            rgba[p + 1] = g;
            rgba[p + 2] = b;
            rgba[p + 3] = alphas ? alphas[py * 4 + px] : a;
          }
        }
      }
    }
    return {kind: 'rgba', width: bw * 4, height: bh * 4, rgba};
  }
  throw new Error(`暂不支持的 ITP 图像格式: ${status.baseFormat}`);
}

function readRevision3(reader) {
  let width = 0;
  let height = 0;
  let nMip = 1;
  let currentMip = 0;
  let status = null;
  let palette = null;
  const mipmaps = [];

  while (true) {
    const fourcc = reader.slice(4).toString('ascii');
    const _chunkSize = reader.u32();
    if (fourcc === 'IHDR') {
      check(reader.u32() === 32, 'IHDR 内部头长度异常');
      width = reader.u32();
      height = reader.u32();
      reader.u32(); // file_size
      const itpRevision = reader.u16();
      const baseFormat = reader.u16();
      const pixelFormat = reader.u16();
      const pixelBitFormat = reader.u16();
      const compression = reader.u16();
      const multiPlane = reader.u16();
      check(reader.u32() === 0, 'IHDR 保留字非 0');
      status = {itpRevision, baseFormat, pixelFormat, pixelBitFormat, compression, multiPlane, useAlpha: null};
    } else if (fourcc === 'IMIP') {
      check(reader.u32() === 12, 'IMIP 长度异常');
      reader.u16();
      nMip = reader.u16() + 1;
      check(reader.u32() === 0, 'IMIP 保留字非 0');
    } else if (fourcc === 'IHAS') {
      check(reader.u32() === 16 && reader.u32() === 0, 'IHAS 异常');
      reader.slice(8);
    } else if (fourcc === 'IPAL') {
      check(reader.u32() === 8, 'IPAL 异常');
      const isExt = reader.u16() !== 0;
      const palSize = reader.u16();
      palette = readIpal(reader, status, isExt, palSize);
    } else if (fourcc === 'IALP') {
      check(reader.u32() === 8, 'IALP 异常');
      status.useAlpha = reader.u16() !== 0;
      check(reader.u16() === 0, 'IALP 保留字非 0');
    } else if (fourcc === 'IDAT') {
      check(reader.u32() === 8 && reader.u16() === 0 && reader.u16() === currentMip, 'IDAT 序号异常');
      mipmaps.push(readIdatMip(reader, status, Math.max(1, width >>> currentMip), Math.max(1, height >>> currentMip)));
      currentMip++;
    } else if (fourcc === 'IEND') {
      break;
    } else {
      throw new Error(`未知的 ITP v3 块: ${fourcc}`);
    }
  }
  check(status && mipmaps.length === nMip, 'ITP v3 缺少图像层');
  return {
    headTag: 'ITP\\xFF',
    width,
    height,
    status,
    kind: mipmaps[0].kind,
    palette,
    mipmaps,
  };
}

// Fast header-only inspection without full pixel decompression.
export function inspectItpHeader(buf) {
  check(buf.length >= 12, 'ITP 数据过短');
  const head = buf.readUInt32LE(0);
  check(head !== MAGIC_PNG && head !== MAGIC_DDS, '输入已是 PNG/DDS 而非 ITP');
  if (head === MAGIC_ITP_V3) {
    const r = new BufReader(buf, 4);
    while (r.remaining >= 8) {
      const fourcc = r.slice(4).toString('ascii');
      const sz = r.u32();
      if (fourcc === 'IHDR') {
        r.u32();
        const width = r.u32();
        const height = r.u32();
        r.u32();
        const rev = r.u16();
        const bft = r.u16();
        const pft = r.u16();
        r.u16();
        const ct = r.u16();
        return {
          headTag: 'ITP\\xFF',
          revision: rev,
          width,
          height,
          baseFormat: BFT_NAMES[bft] || String(bft),
          swizzle: PFT_NAMES[pft] || String(pft),
          compression: CT_NAMES[ct] || String(ct),
        };
      }
      r.slice(sz);
    }
    throw new Error('ITP v3 未找到 IHDR');
  }

  const flags = headToFlags(head);
  const status = statusFromFlags(flags);
  const headTag = head >= 999 && head <= 1006 ? String(head) : '0x' + head.toString(16);
  if (status.baseFormat === BFT.Indexed3) {
    check(buf.length >= 24 && buf.toString('ascii', 8, 12) === 'CCPI', 'ITP 1006 缺少 CCPI');
    const ccpiVer = buf.readUInt16LE(12);
    const palSize = buf.readUInt16LE(14);
    const width = buf.readUInt16LE(18);
    const height = buf.readUInt16LE(20);
    const cFlags = buf.readUInt16LE(22);
    return {
      headTag,
      revision: status.itpRevision,
      ccpiVersion: ccpiVer,
      width,
      height,
      paletteSize: palSize,
      externalPalette: (cFlags & 0x0200) !== 0,
      baseFormat: BFT_NAMES[status.baseFormat],
      swizzle: 'CCPI2x2',
      compression: (cFlags & 0x8000) !== 0 ? 'Bz1' : 'None',
    };
  }

  const width = buf.readUInt32LE(4);
  const height = buf.readUInt32LE(8);
  const paletteSize =
    status.pixelBitFormat === PBFT.Indexed
      ? head === 1000 || head === 1002
        ? 256
        : buf.readUInt32LE(12)
      : null;
  return {
    headTag,
    revision: status.itpRevision,
    width,
    height,
    paletteSize,
    baseFormat: BFT_NAMES[status.baseFormat],
    swizzle: PFT_NAMES[status.pixelFormat],
    compression: CT_NAMES[status.compression],
  };
}

export function parseItp(buf, {externalPalette = null} = {}) {
  check(buf.length >= 12, 'ITP 数据过短');
  const r = new BufReader(buf, 0);
  const head = r.u32();
  check(head !== MAGIC_PNG && head !== MAGIC_DDS, '输入已是 PNG/DDS 而非 ITP');

  let parsed;
  if (head === MAGIC_ITP_V3) {
    parsed = readRevision3(r);
  } else {
    const flags = headToFlags(head);
    const status = statusFromFlags(flags);
    const headTag = head >= 999 && head <= 1006 ? String(head) : '0x' + head.toString(16);
    if (status.baseFormat === BFT.Indexed3) {
      parsed = readCcpi(r, status, headTag);
    } else {
      const width = r.u32();
      const height = r.u32();
      let palette = null;
      if (status.pixelBitFormat === PBFT.Indexed) {
        const palSize = head === 1000 || head === 1002 ? 256 : r.u32();
        palette = readIpal(r, status, false, palSize);
      }
      const mip0 = readIdatMip(r, status, width, height);
      parsed = {
        headTag,
        width,
        height,
        status,
        kind: mip0.kind,
        palette,
        mipmaps: [mip0],
      };
    }
  }

  if (parsed.kind === 'indexed' && !parsed.palette?.colors) {
    check(externalPalette !== null, '此 ITP 使用外部调色板（如 ITC V102 共享调色板），未提供 externalPalette');
    parsed.palette = {external: parsed.palette?.external ?? '', colors: Uint32Array.from(externalPalette)};
  }

  return {
    ...parsed,
    baseFormatName: BFT_NAMES[parsed.status.baseFormat] || String(parsed.status.baseFormat),
    swizzleName: PFT_NAMES[parsed.status.pixelFormat] || String(parsed.status.pixelFormat),
    compressionName: CT_NAMES[parsed.status.compression] || String(parsed.status.compression),
  };
}

export function itpToRgba(itp, mipIndex = 0) {
  const mip = itp.mipmaps[mipIndex];
  check(mip !== undefined, `不存在的 mipmap 层 #${mipIndex}`);
  if (itp.kind === 'rgba') {
    return {width: mip.width, height: mip.height, rgba: mip.rgba};
  }
  const colors = itp.palette?.colors;
  check(colors && colors.length > 0, '缺少调色板无法转 RGBA');
  const rgba = Buffer.allocUnsafe(mip.width * mip.height * 4);
  const idx = mip.pixels;
  for (let i = 0; i < idx.length; i++) {
    const c = colors[idx[i]] ?? 0;
    rgba[i * 4] = (c >>> 16) & 0xff; // BGRA u32 -> RGBA bytes
    rgba[i * 4 + 1] = (c >>> 8) & 0xff;
    rgba[i * 4 + 2] = c & 0xff;
    rgba[i * 4 + 3] = (c >>> 24) & 0xff;
  }
  return {width: mip.width, height: mip.height, rgba};
}

export function itpToPng(itp, {indexed = true, mipIndex = 0} = {}) {
  const mip = itp.mipmaps[mipIndex];
  check(mip !== undefined, `不存在的 mipmap 层 #${mipIndex}`);
  if (itp.kind === 'indexed' && indexed && itp.palette?.colors && itp.palette.colors.length <= 256) {
    return encodePngIndexed(mip.width, mip.height, itp.palette.colors, mip.pixels, {order: 'bgra'});
  }
  const {width, height, rgba} = itpToRgba(itp, mipIndex);
  return encodePngRgba(width, height, rgba);
}
