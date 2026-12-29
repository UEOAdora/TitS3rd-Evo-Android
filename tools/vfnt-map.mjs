// Complete 20,864-glyph VFNT -> Unicode BMP mapping for Trails in the Sky the 3rd Evolution (PCSH10082 Traditional Chinese).
// Represented as 146 contiguous [startCodePoint, runLength] intervals (total 20,864 glyphs).
import {codeToGlyphIndex} from './fnt.mjs';

export const VFNT_GLYPH_COUNT = 20864;

export const VFNT_UNICODE_RUNS = [
  [0x0,128], [0xa2,19], [0xb6,3], [0xd7,1], [0xf7,1], [0xdb,1], [0xdd,1], [0xe0,4],
  [0xe5,2], [0xea,3], [0xee,1], [0xfe,1], [0x2c8,1], [0x2ca,5], [0x2d9,1], [0x2dc,1],
  [0x391,57], [0x401,81], [0x2012,3], [0x2016,38], [0x203c,2], [0x203e,1], [0x20ac,1], [0x2103,7],
  [0x210a,9], [0x2113,4], [0x2117,10], [0x2121,1], [0x2160,26], [0x2190,10], [0x21b8,2],
  [0x21d2,1], [0x21d4,1], [0x21ee,1], [0x2215,33], [0x2252,22], [0x2295,1], [0x23de,1], [0x23fa,3],
  [0x2427,11], [0x2444,1], [0x2447,1], [0x244a,1], [0x2460,30], [0x2500,61], [0x2540,3], [0x2550,82],
  [0x25b2,30], [0x25e2,4], [0x2605,5], [0x2640,3], [0x266a,1], [0x26ab,1],
  [0x2fc7,1], [0x3000,49], [0x3041,190], [0x3105,37], [0x2665,1], [0x2022,1], [0x32a3,1], [0x2122,1],
  [0xae,1], [0xa9,1], [0x338e,20], [0x33c4,18], [0x34df,1], [0x35ce,9], [0x35f3,12], [0x362d,1],
  [0x3a57,7], [0x3dcc,16], [0x4a39,3], [0x4a4b,3], [0x4c04,4], [0x4c7c,2], [0x4e00,511], [0x5000,511],
  [0x5200,256], [0x5301,252], [0x5401,255], [0x5501,511], [0x5701,253], [0x5800,256], [0x5903,509], [0x5b01,250],
  [0x5c01,511], [0x5e02,254], [0x5f01,1046], [0x6328,215], [0x6406,504], [0x6600,512], [0x6802,83], [0x686b,147],
  [0x6900,509], [0x6b00,506], [0x6d00,67], [0x6d58,65], [0x6daa,84], [0x6e00,6], [0x6e19,999], [0x7201,1278],
  [0x7701,254], [0x7802,254], [0x7901,251], [0x7a00,767], [0x7d00,252], [0x7e03,154], [0x7f36,457], [0x8100,511],
  [0x8300,87], [0x8373,141], [0x8401,766], [0x8700,511], [0x8901,192], [0x89d2,462], [0x8c37,200], [0x8d00,28],
  [0x8d64,513], [0x8f9b,1257], [0x9577,111], [0x961c,601], [0x98a8,87], [0x9900,98], [0x9996,106], [0x9a01,107],
  [0x9aa8,88], [0x9b01,255], [0x9c02,121], [0x9ce5,314], [0x9e75,305], [0xfa0c,2], [0xfe30,60], [0xff01,94],
  [0xff64,1], [0xffe0,6],
];

let cachedTable = null;
let cachedReverse = null;

export function buildVfntUnicodeTable() {
  if (cachedTable) return cachedTable;
  const table = new Uint16Array(VFNT_GLYPH_COUNT);
  let pos = 0;
  for (const [start, len] of VFNT_UNICODE_RUNS) {
    for (let k = 0; k < len; k++) table[pos++] = start + k;
  }
  cachedTable = table;
  return table;
}

export function glyphIndexToCodePoint(index) {
  const table = buildVfntUnicodeTable();
  if (!Number.isInteger(index) || index < 0 || index >= table.length) return null;
  return table[index];
}

export function glyphIndexToChar(index) {
  const cp = glyphIndexToCodePoint(index);
  return cp === null ? null : String.fromCharCode(cp);
}

export function charToGlyphIndex(ch) {
  if (!cachedReverse) {
    const table = buildVfntUnicodeTable();
    cachedReverse = new Map();
    for (let i = 0; i < table.length; i++) {
      if (!cachedReverse.has(table[i])) cachedReverse.set(table[i], i);
    }
  }
  if (!ch || ch.length === 0) return null;
  const cp = ch.charCodeAt(0);
  const idx = cachedReverse.get(cp);
  return idx === undefined ? null : idx;
}

// Decode a raw VFNT-encoded byte buffer (ASCII + 2-byte VFNT codes, optional ED6 control codes) to UTF-8 JS string.
export function decodeVfntBytes(buf, start = 0, end = buf.length, {keepControlTags = false} = {}) {
  const table = buildVfntUnicodeTable();
  let out = '';
  let pos = start;
  while (pos < end) {
    const c = buf[pos];
    if (c === 0x00) break;
    if (c < 0x20) {
      if (c === 0x01 || c === 0x0a) {
        out += '\n';
        pos += 1;
      } else if (c === 0x03) {
        out += keepControlTags ? '\n---\n' : '\n';
        pos += 1;
      } else if (c === 0x07) {
        pos += 2;
      } else if (c === 0x1f) {
        if (pos + 2 < end) {
          const itemId = buf.readUInt16LE(pos + 1);
          out += `[item:${itemId}]`;
          pos += 3;
        } else {
          pos += 1;
        }
      } else {
        pos += 1;
      }
      continue;
    }
    if (c < 0x80) {
      out += String.fromCharCode(c);
      pos += 1;
      continue;
    }
    if (c >= 0x80 && c <= 0xec && pos + 1 < end && buf[pos + 1] >= 0x40) {
      const idx = codeToGlyphIndex(c, buf[pos + 1]);
      out += idx < table.length ? String.fromCharCode(table[idx]) : `\u27E6g${idx}\u27E7`;
      pos += 2;
      continue;
    }
    out += `\u27E6x${c.toString(16).padStart(2, '0')}\u27E7`;
    pos += 1;
  }
  return out;
}

// Convert tokenized Evo text (from tokenizeEvoText / parseMbin) to readable UTF-8 string.
export function decodeEvoTokens(tokens, {includeTags = false} = {}) {
  const table = buildVfntUnicodeTable();
  let out = '';
  for (const t of tokens) {
    if (t.type === 'ascii') out += t.char;
    else if (t.type === 'glyph') {
      out += t.glyphIndex >= 0 && t.glyphIndex < table.length
        ? String.fromCharCode(table[t.glyphIndex])
        : `\u27E6g${t.glyphIndex}\u27E7`;
    } else if (t.type === 'newline' || t.type === 'clear') out += '\n';
    else if (t.type === 'item') out += `[item:${t.itemId}]`;
    else if (includeTags && t.type === 'tag') out += t.tag;
  }
  return out;
}

export function buildVfntDictObject() {
  const table = buildVfntUnicodeTable();
  const obj = {};
  for (let i = 0; i < table.length; i++) obj[i] = String.fromCharCode(table[i]);
  return obj;
}

// Audit VFNT mapping table for duplicate Unicode code points and non-monotonic transitions.
export function auditVfntMap() {
  const table = buildVfntUnicodeTable();
  const byCp = new Map();
  for (let i = 0; i < table.length; i++) {
    const cp = table[i];
    if (!byCp.has(cp)) byCp.set(cp, []);
    byCp.get(cp).push(i);
  }
  const duplicates = [];
  for (const [cp, indices] of byCp) {
    if (indices.length > 1) {
      duplicates.push({
        codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
        char: String.fromCharCode(cp),
        glyphIndices: indices,
        reason: indices.some((idx) => idx >= 999 && idx <= 1004)
          ? 'intentional_evo_custom_symbol_block_g999_g1004'
          : 'unexpected_duplicate',
      });
    }
  }
  const nonMonotonic = [];
  for (let i = 1; i < table.length; i++) {
    if (table[i] <= table[i - 1]) {
      nonMonotonic.push({
        glyphIndex: i,
        prevGlyphIndex: i - 1,
        prevCodePoint: `U+${table[i - 1].toString(16).toUpperCase().padStart(4, '0')}`,
        prevChar: String.fromCharCode(table[i - 1]),
        codePoint: `U+${table[i].toString(16).toUpperCase().padStart(4, '0')}`,
        char: String.fromCharCode(table[i]),
        reason: i >= 999 && i <= 1005
          ? 'intentional_evo_custom_symbol_block_g999_g1004'
          : (i === 152 ? 'latin_extended_block_after_division_sign_g151' : 'non_monotonic_boundary'),
      });
    }
  }
  return {
    glyphCount: table.length,
    runCount: VFNT_UNICODE_RUNS.length,
    uniqueCodePoints: byCp.size,
    duplicateCount: duplicates.length,
    duplicates,
    nonMonotonicCount: nonMonotonic.length,
    nonMonotonic,
  };
}
