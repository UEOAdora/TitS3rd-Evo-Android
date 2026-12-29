import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function wrapSource(source) {
  if (typeof source === 'number') {
    const size = fs.fstatSync(source).size;
    return {
      size,
      pfs: null,
      read(offset, n) {
        check(offset >= 0 && offset + n <= size, '读取范围超出文件');
        const b = Buffer.allocUnsafe(n);
        check(fs.readSync(source, b, 0, n, offset) === n, '读取不完整');
        return b;
      },
    };
  }
  check(source && typeof source.read === 'function' && typeof source.size === 'number', '无效的数据源');
  return source;
}

// Standard PSARC 1.3/1.4, zlib blocks. Accepts either a numeric fd or a { size, read(offset, n) } reader.
export function archive(source) {
  const reader = wrapSource(source);
  const {size} = reader;
  const read = (offset, n) => reader.read(offset, n);

  const h = read(0, 32);
  check(h.readUInt32BE(0) === 0x50534152, '未识别 PSAR 文件头，前 8 字节 ' + h.subarray(0, 8).toString('hex'));
  const [version, codec, toc, stride, count, block, flags] = [4, 8, 12, 16, 20, 24, 28].map(i => h.readUInt32BE(i));
  const blockWidth = block === 65536 ? 2 : block === 16777216 ? 3 : (block > 65536 && block < 16777216 && (block & (block - 1)) === 0) ? 3 : 0;
  check(
    [65539, 65540].includes(version) &&
      codec === 0x7a6c6962 &&
      blockWidth > 0 &&
      stride === 30 &&
      !(flags & ~3),
    '不支持此 PSARC 版本、压缩类型或标志'
  );
  const table = 32 + count * stride;
  check(count && count <= 500000 && toc >= table && toc <= size && toc <= 64 * 1024 * 1024, '目录大小异常或超过限制');
  const index = read(0, toc);
  let budget = Math.floor((toc - table) / blockWidth);

  function readBlockLen(slot) {
    return index.readUIntBE(table + blockWidth * slot, blockWidth) || block;
  }

  function entry(i) {
    const start = 32 + stride * i;
    const hash = index.toString('hex', start, start + 16);
    const first = index.readUInt32BE(start + 16);
    const bytes = index.readUIntBE(start + 20, 5);
    const offset = index.readUIntBE(start + 25, 5);
    const blocks = Math.ceil(bytes / block);
    budget -= blocks;
    check(budget >= 0 && (!blocks || (offset >= toc && table + blockWidth * (first + blocks) <= toc)), '块索引越界 #' + i);
    let stored = 0;
    for (let j = 0; j < blocks; j++) stored += readBlockLen(first + j);
    check(offset + stored <= size, '数据截断 #' + i);
    return {i, hash, first, bytes, offset, stored};
  }

  function* chunks(e) {
    let pos = e.offset;
    for (let j = 0; j * block < e.bytes; j++) {
      const packed = readBlockLen(e.first + j);
      const length = Math.min(block, e.bytes - j * block);
      let data = read(pos, packed);
      pos += packed;
      if (packed !== length) {
        const result = inflateSync(data, {maxOutputLength: length, info: true});
        check(result.engine.bytesWritten === packed, '压缩块有多余数据 #' + e.i);
        data = result.buffer;
      }
      check(data.length === length, '解压尺寸异常 #' + e.i);
      yield data;
    }
  }

  const manifest = entry(0);
  check(manifest.bytes <= 32 * 1024 * 1024, '清单超过 32 MiB');
  const rawManifest = Buffer.concat([...chunks(manifest)]);
  const utf8Decoder = new TextDecoder('utf-8', {fatal: true});
  const sjisDecoder = new TextDecoder('shift_jis', {fatal: true});
  let manifestEncoding = 'utf-8';
  const rawLines = [];
  let lineStart = 0;
  for (let i = 0; i <= rawManifest.length; i++) {
    const b = i === rawManifest.length ? 0 : rawManifest[i];
    if (b === 0 || b === 10 || b === 13) {
      if (i > lineStart) rawLines.push(rawManifest.subarray(lineStart, i));
      lineStart = i + 1;
    }
  }

  const names = new Map();
  for (const rawLine of rawLines) {
    let name;
    try {
      name = utf8Decoder.decode(rawLine);
    } catch {
      manifestEncoding = 'shift_jis';
      name = sjisDecoder.decode(rawLine);
    }
    // Sony PSARC hashes raw manifest bytes, uppercasing ASCII a-z when PSARC_IGNORE_CASE (flag bit 0) is set.
    let hashInput = rawLine;
    if (flags & 1) {
      hashInput = Buffer.from(rawLine);
      for (let k = 0; k < hashInput.length; k++) {
        if (hashInput[k] >= 0x61 && hashInput[k] <= 0x7a) hashInput[k] -= 0x20;
      }
    }
    const key = createHash('md5').update(hashInput).digest('hex');
    check(!names.has(key) && names.size < count - 1, '重复或多余的清单条目');
    names.set(key, name);
  }
  check(names.size === count - 1, '清单与目录条目数不符');

  const files = [];
  for (let i = 1; i < count; i++) {
    const e = entry(i);
    const name = names.get(e.hash);
    check(name !== undefined, '文件名无法匹配目录 #' + i);
    names.delete(e.hash);
    files.push({...e, name});
  }

  function findEntry(query) {
    const exact = files.find(e => e.name === query);
    if (exact) return exact;
    const norm = s => {
      const p = s.replace(/\\/g, '/').replace(/^\/+/, '');
      return flags & 1 ? p.toUpperCase() : p;
    };
    const target = norm(query);
    return files.find(e => norm(e.name) === target);
  }

  return {
    version: '1.' + (version & 65535),
    codec: 'zlib',
    blockSize: block,
    flags,
    tocBytes: toc,
    manifestEncoding,
    pfs: reader.pfs ?? null,
    files,
    chunks,
    findEntry,
  };
}
