import {codeToGlyphIndex, renderGlyphLinesPng} from './fnt.mjs';
import {decodeEvoTokens, glyphIndexToChar} from './vfnt-map.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const KIND_NAMES = {
  1: 'ChrTalk',
  2: 'NpcTalk',
  3: 'AnonymousTalk',
};

const CTRL_NAMES = {
  0x01: 'newline',
  0x02: 'wait',
  0x03: 'clear',
  0x05: 'show_all',
  0x06: 'auto_end',
  0x0a: 'linefeed',
  0x18: 'ctrl_18',
};

// Palette colors approximating Falcom ED6/Evo text color codes (\x07<n> or #<n>C)
const TEXT_PALETTE = {
  0: [242, 245, 250, 255],
  1: [255, 120, 110, 255],
  2: [120, 200, 255, 255],
  3: [195, 155, 255, 255],
  4: [140, 235, 150, 255],
  5: [175, 225, 255, 255],
  7: [255, 225, 130, 255],
};

function charRoleName(charId) {
  if (charId === 0x00fe) return 'self';
  if (charId === 0x00ff) return 'anonymous';
  if (charId === 0x00fd) return 'custom_npc';
  return `chr_0x${charId.toString(16).padStart(4, '0')}`;
}

function matchHashTag(buf, pos, end) {
  if (buf[pos] !== 0x23) return null; // '#'
  let p = pos + 1;
  if (p < end && buf[p] === 0x2d) p++; // optional '-'
  const digitStart = p;
  while (p < end && buf[p] >= 0x30 && buf[p] <= 0x39) p++;
  if (p < end && buf[p] >= 0x41 && buf[p] <= 0x5a) {
    const cmd = String.fromCharCode(buf[p]);
    // Only treat as control tag when digits exist or known 0-arg tags (#C, #R, #S, #W, #A, #B)
    if (p > digitStart || 'CRSWAB'.includes(cmd)) {
      const tag = buf.toString('ascii', pos, p + 1);
      const arg = p > digitStart ? Number(buf.toString('ascii', pos + 1, p)) : null;
      return {tag, cmd, arg, length: p + 1 - pos};
    }
  }
  return null;
}

export function tokenizeEvoText(buf, start = 0, end = buf.length) {
  const tokens = [];
  const voiceIds = [];
  const audioVoiceIds = [];
  const lineIds = [];
  const portraitIds = [];
  const controlTags = [];
  const lines = [[]];
  let currentColor = 0;

  let pos = start;
  while (pos < end) {
    const c = buf[pos];
    if (c === 0x00) break;

    if (c < 0x20) {
      if (c === 0x01 || c === 0x0a) {
        tokens.push({type: 'newline', code: c});
        lines.push([]);
        pos += 1;
      } else if (c === 0x07) {
        check(pos + 1 < end, 'MBIN 颜色控制码截断');
        currentColor = buf[pos + 1];
        tokens.push({type: 'color', color: currentColor});
        pos += 2;
      } else if (c === 0x1f) {
        check(pos + 2 < end, 'MBIN 物品控制码截断');
        const itemId = buf.readUInt16LE(pos + 1);
        tokens.push({type: 'item', itemId});
        pos += 3;
      } else {
        tokens.push({type: CTRL_NAMES[c] || 'ctrl', code: c});
        pos += 1;
      }
      continue;
    }

    if (c === 0x23) {
      const ht = matchHashTag(buf, pos, end);
      if (ht) {
        tokens.push({type: 'tag', tag: ht.tag, cmd: ht.cmd, arg: ht.arg});
        controlTags.push(ht.tag);
        if (ht.cmd === 'J' || ht.cmd === 'V') {
          voiceIds.push(ht.tag);
          if (ht.cmd === 'V') audioVoiceIds.push(ht.tag);
          else lineIds.push(ht.tag);
        } else if (ht.cmd === 'F') portraitIds.push(ht.tag);
        else if (ht.cmd === 'C' && ht.arg !== null) currentColor = ht.arg;
        pos += ht.length;
        continue;
      }
    }

    if (c < 0x80) {
      const ch = String.fromCharCode(c);
      tokens.push({type: 'ascii', char: ch, glyphIndex: c, color: currentColor});
      lines[lines.length - 1].push({glyphIndex: c, codeHex: c.toString(16).padStart(2, '0'), color: currentColor});
      pos += 1;
      continue;
    }

    check(c >= 0x80 && c <= 0xec && pos + 1 < end, `MBIN 非法双字节首字节 0x${c.toString(16)} @${pos}`);
    const trail = buf[pos + 1];
    const glyphIndex = codeToGlyphIndex(c, trail);
    const codeHex = (((c << 8) | trail) >>> 0).toString(16).padStart(4, '0');
    tokens.push({type: 'glyph', codeHex, glyphIndex, color: currentColor});
    lines[lines.length - 1].push({glyphIndex, codeHex, color: currentColor});
    pos += 2;
  }

  return {tokens, voiceIds, audioVoiceIds, lineIds, portraitIds, controlTags, lines};
}

// Parse localized Chinese Evolution dialogue table (data_3rd/msg/*.mbin).
export function parseMbin(buf) {
  check(buf.length >= 4, 'MBIN 文件过短');
  const count = buf.readUInt32LE(0);
  const poolBase = 4 + count * 8;
  check(count <= 200000 && poolBase <= buf.length, 'MBIN 目录越界');
  const poolBytes = buf.length - poolBase;

  const rawRecords = [];
  let prevOff = 0;
  for (let i = 0; i < count; i++) {
    const kind = buf.readUInt32LE(4 + i * 8);
    const relOffset = buf.readUInt32LE(4 + i * 8 + 4);
    check(KIND_NAMES[kind] !== undefined, `未知的 MBIN 条目类型 ${kind} #${i}`);
    check(relOffset >= prevOff && relOffset < poolBytes, `MBIN 字符串偏移异常 #${i}`);
    prevOff = relOffset;
    rawRecords.push({kind, relOffset});
  }

  const entries = [];
  const kindCounts = {ChrTalk: 0, NpcTalk: 0, AnonymousTalk: 0};
  let nonEmptyCount = 0;
  let totalVoiceTags = 0;

  for (let i = 0; i < count; i++) {
    const {kind, relOffset} = rawRecords[i];
    const kindName = KIND_NAMES[kind];
    kindCounts[kindName]++;
    const nextOff = i + 1 < count ? rawRecords[i + 1].relOffset : poolBytes;
    const slice = buf.subarray(poolBase + relOffset, poolBase + nextOff);
    check(slice.length >= 1 && slice[slice.length - 1] === 0, `MBIN 条目缺少结尾 NUL #${i}`);

    if (slice.length === 1) {
      entries.push({
        index: i,
        kind,
        kindName,
        relOffset,
        byteLength: 1,
        empty: true,
        charId: null,
        charRole: null,
        speakerGlyphs: null,
        speakerText: null,
        text: '',
        voiceIds: [],
        audioVoiceIds: [],
        lineIds: [],
        portraitIds: [],
        controlTags: [],
        lineGlyphCount: 0,
        lines: [],
        tokens: [],
      });
      continue;
    }

    nonEmptyCount++;
    check(slice.length >= 4 && slice[0] === 0, `MBIN 条目前缀异常 #${i}`);
    const charId = slice.readUInt16LE(1);
    let bodyStart = 3;
    let speakerGlyphs = null;
    let speakerText = null;

    if (kind === 2) {
      const nul = slice.indexOf(0, 3);
      check(nul >= 3 && nul < slice.length - 1, `MBIN NpcTalk 缺少说话人名称结尾 #${i}`);
      const spk = tokenizeEvoText(slice, 3, nul);
      speakerGlyphs = spk.lines[0] || [];
      speakerText = speakerGlyphs.map(g => glyphIndexToChar(g.glyphIndex) ?? `⟦g${g.glyphIndex}⟧`).join('');
      bodyStart = nul + 1;
    }

    const parsed = tokenizeEvoText(slice, bodyStart, slice.length - 1);
    totalVoiceTags += parsed.voiceIds.length;
    const lineGlyphCount = parsed.lines.reduce((n, l) => n + l.length, 0);
    const text = decodeEvoTokens(parsed.tokens);

    entries.push({
      index: i,
      kind,
      kindName,
      relOffset,
      byteLength: slice.length,
      empty: false,
      charId,
      charRole: charRoleName(charId),
      speakerGlyphs,
      speakerText,
      text,
      voiceIds: parsed.voiceIds,
      audioVoiceIds: parsed.audioVoiceIds,
      lineIds: parsed.lineIds,
      portraitIds: parsed.portraitIds,
      controlTags: parsed.controlTags,
      lineGlyphCount,
      lines: parsed.lines,
      tokens: parsed.tokens,
    });
  }

  return {
    format: 'falcom-evo-mbin',
    count,
    nonEmptyCount,
    poolBase,
    poolBytes,
    kindCounts,
    totalVoiceTags,
    entries,
  };
}

function asciiToRun(str, color) {
  return [...str].map(ch => ({glyphIndex: ch.charCodeAt(0), color}));
}

// Render selected MBIN dialogue entries directly into a readable PNG image using vitafont2bit.fnt.
export function renderMbinPreviewPng(mbin, fnt, {entryIndex = null, maxEntries = 10} = {}) {
  const selected =
    entryIndex !== null
      ? [mbin.entries[entryIndex]].filter(Boolean)
      : mbin.entries.filter(e => !e.empty).slice(0, maxEntries);
  check(selected.length > 0, '没有可渲染的 MBIN 台词条目');

  const headerColor = [135, 195, 255, 255];
  const speakerColor = [255, 215, 120, 255];
  const visualLines = [];

  for (const e of selected) {
    if (e.empty) {
      visualLines.push(asciiToRun(`#${e.index} [empty]`, headerColor));
      continue;
    }
    const metaParts = [`#${e.index}`, e.kindName, e.charRole];
    if (e.voiceIds.length) metaParts.push(e.voiceIds.join(','));
    if (e.portraitIds.length) metaParts.push(e.portraitIds.join(','));
    const hdrRun = asciiToRun(metaParts.join(' '), headerColor);
    if (e.speakerGlyphs && e.speakerGlyphs.length > 0) {
      hdrRun.push(...asciiToRun('  [', speakerColor));
      hdrRun.push(...e.speakerGlyphs.map(g => ({glyphIndex: g.glyphIndex, color: speakerColor})));
      hdrRun.push(...asciiToRun(']', speakerColor));
    }
    visualLines.push(hdrRun);

    for (const line of e.lines) {
      if (line.length === 0) continue;
      visualLines.push(
        line.map(g => ({
          glyphIndex: g.glyphIndex,
          color: TEXT_PALETTE[g.color] || TEXT_PALETTE[0],
        }))
      );
    }
  }

  return renderGlyphLinesPng(fnt, visualLines);
}
