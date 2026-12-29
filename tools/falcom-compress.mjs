function check(ok, message) {
  if (!ok) throw new Error(message);
}

class GrowBuf {
  constructor(initialCapacity = 4096) {
    this.buf = Buffer.allocUnsafe(Math.max(64, initialCapacity));
    this.length = 0;
  }

  ensure(extra) {
    const needed = this.length + extra;
    if (needed <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < needed) cap *= 2;
    const next = Buffer.allocUnsafe(cap);
    this.buf.copy(next, 0, 0, this.length);
    this.buf = next;
  }

  pushByte(b) {
    this.ensure(1);
    this.buf[this.length++] = b;
  }

  extend(slice) {
    this.ensure(slice.length);
    slice.copy(this.buf, this.length);
    this.length += slice.length;
  }

  constant(count, byteVal) {
    this.ensure(count);
    this.buf.fill(byteVal, this.length, this.length + count);
    this.length += count;
  }

  repeat(count, distance) {
    check(distance > 0 && distance <= this.length, `LZ77 回溯距离越界: dist=${distance}, len=${this.length}`);
    this.ensure(count);
    let src = this.length - distance;
    let dst = this.length;
    for (let i = 0; i < count; i++) {
      this.buf[dst++] = this.buf[src++];
    }
    this.length += count;
  }

  pop() {
    check(this.length > 0, '空缓冲区无法弹出');
    this.length--;
  }

  toBuffer() {
    return this.buf.subarray(0, this.length);
  }
}

function bzipDecompressMode2(data, out) {
  let pos = 0;
  function u8() {
    check(pos < data.length, 'bzip mode2 读取越界');
    return data[pos++];
  }
  function u16() {
    check(pos + 2 <= data.length, 'bzip mode2 u16 读取越界');
    const v = data.readUInt16LE(pos);
    pos += 2;
    return v;
  }

  let bitsVal = u16();
  let nextBit = 0x0100; // skip leading 0x00 mode marker byte

  function bit() {
    if (nextBit === 0) {
      bitsVal = u16();
      nextBit = 1;
    }
    const v = (bitsVal & nextBit) !== 0;
    nextBit = (nextBit << 1) & 0xffff;
    return v;
  }

  function bits(n) {
    let x = 0;
    const rem = n & 7;
    for (let i = 0; i < rem; i++) x = (x << 1) | (bit() ? 1 : 0);
    const bytes = n >>> 3;
    for (let i = 0; i < bytes; i++) x = (x << 8) | u8();
    return x;
  }

  function readCount() {
    if (bit()) return 2;
    if (bit()) return 3;
    if (bit()) return 4;
    if (bit()) return 5;
    if (bit()) return 6 + bits(3);
    return 14 + bits(8);
  }

  while (true) {
    if (!bit()) {
      out.pushByte(u8());
    } else if (!bit()) {
      const dist = bits(8);
      const count = readCount();
      out.repeat(count, dist);
    } else {
      const dist = bits(13);
      if (dist === 0) break;
      if (dist === 1) {
        const extra = bit() ? bits(12) : bits(4);
        out.constant(14 + extra, u8());
      } else {
        const count = readCount();
        out.repeat(count, dist);
      }
    }
  }
  return pos;
}

function bzipDecompressMode1(data, out) {
  let pos = 0;
  let lastDist = 0;
  function u8() {
    check(pos < data.length, 'bzip mode1 读取越界');
    return data[pos++];
  }

  while (pos < data.length) {
    const cmd = u8();
    if ((cmd & 0xc0) === 0x00) {
      let n = cmd & 0x1f;
      if (cmd & 0x20) n = (n << 8) | u8();
      check(pos + n <= data.length, 'bzip mode1 字面量越界');
      out.extend(data.subarray(pos, pos + n));
      pos += n;
    } else if ((cmd & 0xe0) === 0x40) {
      let n = cmd & 0x0f;
      if (cmd & 0x10) n = (n << 8) | u8();
      out.constant(4 + n, u8());
    } else if ((cmd & 0xe0) === 0x60) {
      out.repeat(cmd & 0x1f, lastDist);
    } else {
      const n = (cmd >>> 5) & 0x03;
      lastDist = ((cmd & 0x1f) << 8) | u8();
      out.repeat(4 + n, lastDist);
    }
  }
  return pos;
}

export function bzipDecompress(data, out) {
  if (data.length > 0 && data[0] === 0) {
    return bzipDecompressMode2(data, out);
  }
  return bzipDecompressMode1(data, out);
}

function readEd6Chunk(buf, pos, out) {
  check(pos + 2 <= buf.length, 'ED6 压缩分块头越界');
  const expectedEnd = pos + buf.readUInt16LE(pos);
  check(expectedEnd >= pos + 2 && expectedEnd <= buf.length, 'ED6 压缩分块长度异常');
  const startOut = out.length;
  const consumed = bzipDecompress(buf.subarray(pos + 2, expectedEnd), out);
  check(pos + 2 + consumed === expectedEnd, 'ED6 压缩分块读取位置不匹配');
  return {nextPos: expectedEnd, produced: out.length - startOut};
}

export function ed7Decompress(buf, startOffset = 0, out = null) {
  check(startOffset + 12 <= buf.length, 'ED7 压缩头过短');
  const inSize = buf.readUInt32LE(startOffset);
  const expectedInEnd = startOffset + 4 + inSize;
  const outSize = buf.readUInt32LE(startOffset + 4);
  const nChunks = buf.readUInt32LE(startOffset + 8);
  check(expectedInEnd <= buf.length, 'ED7 压缩输入越界');

  const dst = out || new GrowBuf(outSize + 4);
  const expectedOutLen = dst.length + outSize;
  let pos = startOffset + 12;

  for (let n = 0; n < nChunks; n++) {
    const {nextPos, produced} = readEd6Chunk(buf, pos, dst);
    pos = nextPos;
    if (dst.length > expectedOutLen) {
      check(produced <= 2 && dst.length - expectedOutLen <= 2, `ED7 末尾多余解压数据 (${produced} 字节)`);
      while (dst.length > expectedOutLen) dst.pop();
    }
    check(pos < buf.length, 'ED7 缺少分块尾标');
    const flag = buf[pos++];
    check((flag !== 0) === (n !== nChunks - 1), `ED7 分块续标异常 #${n}/${nChunks - 1}: ${flag}`);
  }

  check(pos === expectedInEnd, 'ED7 输入总消费字节不匹配');
  check(dst.length === expectedOutLen, 'ED7 解压总输出长度不匹配');
  return {bytesRead: pos - startOffset, data: dst.toBuffer()};
}

function c77DecompressChunk(buf, startOffset, mode, dst) {
  check(startOffset + 8 <= buf.length, 'C77 分块头过短');
  const inSize = buf.readUInt32LE(startOffset);
  const outSize = buf.readUInt32LE(startOffset + 4);
  const endPos = startOffset + 8 + inSize;
  check(endPos <= buf.length, 'C77 分块输入越界');
  const expectedOut = dst.length + outSize;
  const slice = buf.subarray(startOffset + 8, endPos);

  if (mode === 1) {
    check(slice.length >= 4, 'C77 mode1 过短');
    const subMode = slice.readUInt32LE(0);
    let p = 4;
    if (subMode === 0) {
      dst.extend(slice.subarray(p));
    } else if (subMode === 8) {
      while (p < slice.length) {
        const x1 = slice[p++];
        const x2 = slice[p++];
        if (x1 === 0) {
          dst.extend(slice.subarray(p, p + x2));
          p += x2;
        } else {
          dst.repeat(x1, x2 + 1);
          dst.pushByte(slice[p++]);
        }
      }
    } else if (subMode < 16) {
      const mask = (1 << subMode) - 1;
      while (p < slice.length) {
        const x = slice.readUInt16LE(p);
        p += 2;
        const x1 = x & mask;
        const x2 = x >>> subMode;
        if (x1 === 0) {
          dst.extend(slice.subarray(p, p + x2));
          p += x2;
        } else {
          dst.repeat(x1, x2 + 1);
          dst.pushByte(slice[p++]);
        }
      }
    } else {
      throw new Error(`不支持的 C77 子模式 1.${subMode}`);
    }
  } else if (mode === 2) {
    let p = 0;
    const readLen = v => {
      let len = v;
      if (v === 15) {
        while (true) {
          check(p < slice.length, 'C77 mode2 长度越界');
          const n = slice[p++];
          len += n;
          if (n !== 255) break;
        }
      }
      return len;
    };
    while (p < slice.length) {
      const h = slice[p++];
      const litLen = readLen(h >>> 4);
      check(p + litLen <= slice.length, 'C77 mode2 字面量越界');
      dst.extend(slice.subarray(p, p + litLen));
      p += litLen;
      if (p >= slice.length) break;
      check(p + 2 <= slice.length, 'C77 mode2 回溯距离越界');
      const dist = slice.readUInt16LE(p);
      p += 2;
      const repLen = readLen(h & 0x0f) + 4;
      dst.repeat(repLen, dist);
    }
  } else {
    throw new Error(`不支持的 C77 模式: ${mode}`);
  }

  check(dst.length === expectedOut, 'C77 分块输出长度不匹配');
  return 8 + inSize;
}

export function freadp(buf, startOffset = 0, out = null) {
  check(startOffset + 4 <= buf.length, 'freadp 输入过短');
  const firstWord = buf.readUInt32LE(startOffset);
  if ((firstWord & 0x80000000) !== 0) {
    check(startOffset + 20 <= buf.length, 'freadp C77 头过短');
    const mode = firstWord & 0x7fffffff;
    const nChunks = buf.readUInt32LE(startOffset + 4);
    const inSize = buf.readUInt32LE(startOffset + 8);
    const outSize = buf.readUInt32LE(startOffset + 16);
    const expectedInEnd = startOffset + 20 + inSize;
    check(expectedInEnd <= buf.length, 'freadp C77 输入越界');

    const dst = out || new GrowBuf(outSize);
    const expectedOutLen = dst.length + outSize;
    let pos = startOffset + 20;
    for (let i = 0; i < nChunks; i++) {
      pos += c77DecompressChunk(buf, pos, mode, dst);
    }
    check(pos === expectedInEnd, 'freadp C77 输入消费不匹配');
    check(dst.length === expectedOutLen, 'freadp C77 输出长度不匹配');
    return {bytesRead: pos - startOffset, data: dst.toBuffer()};
  }
  return ed7Decompress(buf, startOffset, out);
}

export function freadpMulti(buf, startOffset, expectedOutBytes) {
  const dst = new GrowBuf(expectedOutBytes);
  let pos = startOffset;
  while (dst.length < expectedOutBytes) {
    const {bytesRead} = freadp(buf, pos, dst);
    pos += bytesRead;
  }
  check(dst.length === expectedOutBytes, 'freadpMulti 输出长度不匹配');
  return {bytesRead: pos - startOffset, data: dst.toBuffer()};
}

// Limit the allocation and all expansions to the expected size of one mesh stream.
export function readMeshStream(buf, start, expected) {
  check(Number.isSafeInteger(expected) && expected > 0 && expected <= 64*1024*1024, 'Invalid mesh stream size');
  class Limited extends GrowBuf {
    ensure(extra) {
      check(extra >= 0 && this.length + extra <= expected + 2, 'Mesh decompression overflow');
      super.ensure(extra);
    }
  }
  const c77 = buf.readUInt32LE(start) >= 0x80000000;
  check(buf.readUInt32LE(start+(c77?16:4)) === expected, 'Mesh stream length mismatch');
  const result = freadp(buf,start,new Limited(expected+2));
  check(result.data.length === expected, 'Incomplete mesh stream');
  return result;
}
