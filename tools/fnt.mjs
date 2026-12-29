import {encodePngRgba} from './png.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Convert 1-byte ASCII (0x00..0x7F) or 2-byte custom font code (lead 0x80..0xEC, trail 0x40..0xFF) to VFNT glyph index.
export function codeToGlyphIndex(lead, trail) {
  if (trail === undefined) {
    check(lead >= 0 && lead < 0x80, '单字节字符超出 0x00..0x7F');
    return lead;
  }
  check(lead >= 0x80 && lead <= 0xec && trail >= 0x40 && trail <= 0xff, '双字节字库编码超出有效范围');
  return 64 + (lead - 0x80) * 192 + (trail - 0x40);
}

export function glyphIndexToCode(index) {
  check(Number.isInteger(index) && index >= 0, '无效的字形索引');
  if (index < 128) {
    return {bytes: [index], hex: index.toString(16).padStart(2, '0')};
  }
  const rel = index - 64;
  const lead = 0x80 + Math.floor(rel / 192);
  const trail = 0x40 + (rel % 192);
  return {
    bytes: [lead, trail],
    hex: (((lead << 8) | trail) >>> 0).toString(16).padStart(4, '0'),
  };
}

// Parse PS Vita Evolution VFNT 2-bit proportional bitmap font (e.g. data_3rd/system/vitafont2bit.fnt).
export function parseFnt(buf) {
  check(buf.length >= 0x108 && buf.toString('ascii', 0, 4) === 'VFNT', '未识别 VFNT 字库文件头');
  const height = buf.readUInt32LE(0x04);
  const bpp = buf.readUInt32LE(0x08);
  const bitmapBytes = buf.readUInt32LE(0x0c);
  const totalColumns = buf.readUInt32LE(0x10);
  const spaceWidth = buf.readUInt32LE(0x14);
  const glyphCount = buf.readUInt32LE(0x40);
  check(height === 32 && bpp === 2, `不支持的 VFNT 字高 (${height}) 或位深 (${bpp})`);
  check(totalColumns * 8 === bitmapBytes, 'VFNT 列数与位图字节数不一致');

  const tableOffset = 0x104;
  const bitmapOffset = tableOffset + (glyphCount + 1) * 4;
  check(glyphCount > 0 && glyphCount <= 100000 && bitmapOffset + bitmapBytes === buf.length, 'VFNT 目录与文件总长不匹配');

  const glyphs = new Array(glyphCount);
  let expectedOff = 0;
  let minWidth = Infinity;
  let maxWidth = 0;
  let nonEmptyGlyphs = 0;

  for (let i = 0; i < glyphCount; i++) {
    const raw = buf.readUInt32LE(tableOffset + i * 4);
    const offset = raw & 0xffffff;
    const width = raw >>> 24;
    check(offset === expectedOff, `VFNT 字形偏移不连续 #${i}: 期望 ${expectedOff}, 实际 ${offset}`);
    expectedOff += width * 8;
    if (width > 0) nonEmptyGlyphs++;
    if (width < minWidth) minWidth = width;
    if (width > maxWidth) maxWidth = width;
    glyphs[i] = {index: i, width, offset};
  }

  const sentinel = buf.readUInt32LE(tableOffset + glyphCount * 4);
  check((sentinel & 0xffffff) === bitmapBytes && (sentinel >>> 24) === 0, 'VFNT 末尾哨兵记录校验失败');
  check(expectedOff === bitmapBytes, 'VFNT 字形位图总长度不匹配');

  return {
    magic: 'VFNT',
    height,
    bpp,
    spaceWidth,
    glyphCount,
    nonEmptyGlyphs,
    minWidth: minWidth === Infinity ? 0 : minWidth,
    maxWidth,
    tableOffset,
    bitmapOffset,
    bitmapBytes,
    totalColumns,
    glyphs,
    raw: buf,
  };
}

export function decodeGlyphAlpha(fnt, glyphIndex) {
  check(glyphIndex >= 0 && glyphIndex < fnt.glyphCount, `字形索引越界: ${glyphIndex}`);
  const {width, offset} = fnt.glyphs[glyphIndex];
  const {height, bitmapOffset, raw} = fnt;
  const alpha = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    const colOff = bitmapOffset + offset + x * 8;
    const w0 = raw.readUInt32LE(colOff);
    const w1 = raw.readUInt32LE(colOff + 4);
    for (let y = 0; y < 16; y++) {
      const shade0 = (w0 >>> ((15 - y) * 2)) & 3;
      const shade1 = (w1 >>> ((15 - y) * 2)) & 3;
      alpha[y * width + x] = shade0 * 85;
      alpha[(y + 16) * width + x] = shade1 * 85;
    }
  }
  return {width, height, alpha};
}

function blendGlyph(dstRgba, dstWidth, dstHeight, dstX, dstY, glyphAlpha, gWidth, gHeight, fg) {
  const [fr, fgC, fb, fa = 255] = fg;
  for (let y = 0; y < gHeight; y++) {
    const py = dstY + y;
    if (py < 0 || py >= dstHeight) continue;
    for (let x = 0; x < gWidth; x++) {
      const px = dstX + x;
      if (px < 0 || px >= dstWidth) continue;
      const a = Math.round((glyphAlpha[y * gWidth + x] * fa) / 255);
      if (a === 0) continue;
      const p = (py * dstWidth + px) * 4;
      const inv = 255 - a;
      dstRgba[p] = Math.round((fr * a + dstRgba[p] * inv) / 255);
      dstRgba[p + 1] = Math.round((fgC * a + dstRgba[p + 1] * inv) / 255);
      dstRgba[p + 2] = Math.round((fb * a + dstRgba[p + 2] * inv) / 255);
      dstRgba[p + 3] = Math.min(255, dstRgba[p + 3] + a);
    }
  }
}

function fillBackground(width, height, bg) {
  const rgba = Buffer.allocUnsafe(width * height * 4);
  const [r, g, b, a = 255] = bg;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  }
  return rgba;
}

export function renderFontSheetPng(
  fnt,
  {start = 0, count = 512, columns = 32, fg = [242, 245, 250, 255], bg = [20, 24, 32, 255]} = {}
) {
  check(start >= 0 && start < fnt.glyphCount, '起始字形索引越界');
  const actualCount = Math.min(count, fnt.glyphCount - start);
  check(actualCount > 0 && columns > 0, '无效的字表参数');
  const cellW = Math.max(fnt.maxWidth + 4, 34);
  const cellH = fnt.height + 4;
  const cols = Math.min(columns, actualCount);
  const rows = Math.ceil(actualCount / cols);
  const width = cols * cellW;
  const height = rows * cellH;
  const rgba = fillBackground(width, height, bg);

  for (let i = 0; i < actualCount; i++) {
    const gIdx = start + i;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const {width: gw, height: gh, alpha} = decodeGlyphAlpha(fnt, gIdx);
    const dx = col * cellW + Math.floor((cellW - gw) / 2);
    const dy = row * cellH + 2;
    blendGlyph(rgba, width, height, dx, dy, alpha, gw, gh, fg);
  }
  return {width, height, start, count: actualCount, png: encodePngRgba(width, height, rgba)};
}

// Render lines of glyph runs: each line is an array of { glyphIndex, color? }.
export function renderGlyphLinesPng(
  fnt,
  lines,
  {padding = 12, lineGap = 6, charGap = 1, fg = [242, 245, 250, 255], bg = [20, 24, 32, 255]} = {}
) {
  const spaceAdv = Math.max(8, Math.floor(fnt.spaceWidth / 2));
  const glyphAdvance = idx => {
    if (idx === 0x20) return spaceAdv;
    const w = fnt.glyphs[idx]?.width ?? 0;
    return w > 0 ? w + charGap : spaceAdv;
  };

  let maxLineW = 32;
  for (const line of lines) {
    let w = 0;
    for (const item of line) {
      const idx = typeof item === 'number' ? item : item.glyphIndex;
      w += glyphAdvance(idx);
    }
    if (w > maxLineW) maxLineW = w;
  }

  const rowH = fnt.height + lineGap;
  const width = maxLineW + padding * 2;
  const height = Math.max(1, lines.length) * rowH - lineGap + padding * 2;
  const rgba = fillBackground(width, height, bg);

  for (let row = 0; row < lines.length; row++) {
    let curX = padding;
    const curY = padding + row * rowH;
    for (const item of lines[row]) {
      const idx = typeof item === 'number' ? item : item.glyphIndex;
      const color = (typeof item === 'object' && item.color) || fg;
      if (idx !== 0x20 && idx >= 0 && idx < fnt.glyphCount) {
        const {width: gw, height: gh, alpha} = decodeGlyphAlpha(fnt, idx);
        if (gw > 0) blendGlyph(rgba, width, height, curX, curY, alpha, gw, gh, color);
      }
      curX += glyphAdvance(idx);
    }
  }
  return {width, height, png: encodePngRgba(width, height, rgba)};
}
