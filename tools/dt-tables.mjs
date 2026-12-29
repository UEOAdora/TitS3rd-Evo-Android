import {names as parseNameTableRaw} from './name-table.mjs';
import {tokenizeEvoText} from './mbin.mjs';
import {buildVfntDictObject, decodeEvoTokens, decodeVfntBytes} from './vfnt-map.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function readVfntCString(buf, offset) {
  if (offset <= 0 || offset >= buf.length) return '';
  let p = offset;
  while (p < buf.length) {
    const b = buf[p];
    if (b === 0x00) break;
    if (b === 0x07 && p + 1 < buf.length) {
      p += 2;
      continue;
    }
    if (b === 0x1f && p + 2 < buf.length) {
      p += 3;
      continue;
    }
    p++;
  }
  const raw = buf.subarray(offset, p);
  if (raw.length === 0) return '';
  try {
    return decodeEvoTokens(tokenizeEvoText(raw).tokens);
  } catch {
    return decodeVfntBytes(raw);
  }
}

function readOffsetHeader(buf) {
  check(buf.length >= 2, '_dt 文件过短');
  const first = buf.readUInt16LE(0);
  check(first >= 2 && first % 2 === 0 && first <= buf.length, `_dt 偏移表头非法: ${first}`);
  const count = first / 2;
  const offsets = new Array(count);
  for (let i = 0; i < count; i++) offsets[i] = buf.readUInt16LE(i * 2);
  return offsets;
}

export function parseNameDt(buf) {
  const rows = parseNameTableRaw(buf, buildVfntDictObject());
  return {
    format: 'falcom-dt-name',
    count: rows.length,
    entries: rows.map(r => ({
      list: r.list,
      id: r.id,
      name: r.candidate ?? '',
      files: r.files,
    })),
  };
}

export function parseTownDt(buf) {
  check(buf.length >= 4, 't_town._dt 过短');
  const count = buf.readUInt16LE(0);
  check(2 + count * 2 <= buf.length, 't_town._dt 计数越界');
  const entries = [];
  for (let i = 0; i < count; i++) {
    const off = buf.readUInt16LE(2 + i * 2);
    check(off < buf.length, `t_town._dt 偏移越界 #${i}`);
    const nul = buf.indexOf(0, off);
    check(nul >= off, `t_town._dt 字符串未终止 #${i}`);
    const name = decodeVfntBytes(buf.subarray(off, nul));
    const kind = nul + 1 < buf.length ? buf[nul + 1] : null;
    entries.push({id: i, offset: off, name, kind});
  }
  return {format: 'falcom-dt-town', count: entries.length, entries};
}

export function parseQuestDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 54 > buf.length) break;
    const id = buf.readUInt16LE(o);
    const section = buf.readUInt16LE(o + 4);
    const orderIndex = buf.readUInt16LE(o + 6);
    const bp = buf.readUInt16LE(o + 8);
    const mira = buf.readUInt16LE(o + 10);
    const flags = [buf.readUInt16LE(o + 12), buf.readUInt16LE(o + 14), buf.readUInt16LE(o + 16)];
    const nameOff = buf.readUInt16LE(o + 18);
    const descOff = buf.readUInt16LE(o + 20);
    const steps = [];
    for (let s = 0; s < 16; s++) {
      const soff = buf.readUInt16LE(o + 22 + s * 2);
      if (soff > 0 && soff < buf.length) {
        const text = readVfntCString(buf, soff);
        if (text) steps.push({step: s, text});
      }
    }
    entries.push({
      index: i,
      id,
      section,
      orderIndex,
      bp,
      mira,
      flags,
      name: readVfntCString(buf, nameOff),
      description: readVfntCString(buf, descOff),
      steps,
    });
  }
  return {format: 'falcom-dt-quest', count: entries.length, entries};
}

export function parseItemTextDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 8 > buf.length) continue;
    const id = buf.readUInt16LE(o);
    const unk = buf.readUInt16LE(o + 2);
    const nameOff = buf.readUInt16LE(o + 4);
    const descOff = buf.readUInt16LE(o + 6);
    entries.push({
      index: i,
      id,
      unk,
      name: readVfntCString(buf, nameOff),
      description: readVfntCString(buf, descOff),
    });
  }
  return {format: 'falcom-dt-item-text', count: entries.length, entries};
}

export function parseItemDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 36 > buf.length) continue;
    entries.push({
      index: i,
      id: buf.readUInt16LE(o),
      flags: buf.readUInt16LE(o + 2),
      kind: buf[o + 4],
      subtype: buf[o + 5],
      target: buf[o + 6],
      range: buf[o + 7],
      effect1: buf[o + 8],
      effect2: buf[o + 9],
      hp: buf.readInt16LE(o + 10),
      ep: buf.readInt16LE(o + 12),
      str: buf.readInt16LE(o + 14),
      def: buf.readInt16LE(o + 16),
      ats: buf.readInt16LE(o + 18),
      adf: buf.readInt16LE(o + 20),
      dex: buf.readInt16LE(o + 22),
      agl: buf.readInt16LE(o + 24),
      mov: buf.readInt16LE(o + 26),
      spd: buf.readInt16LE(o + 28),
      price: buf.readUInt32LE(o + 32),
    });
  }
  return {format: 'falcom-dt-item', count: entries.length, entries};
}

export function parseMagicDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 32 > buf.length) continue;
    const animation = buf.readUInt16LE(o);
    const flags = buf[o + 2];
    const target = buf[o + 3];
    const effect = buf[o + 4];
    const element = buf[o + 5];
    const range = buf[o + 6];
    const shape = buf[o + 7];
    const radius = buf.readUInt16LE(o + 8);
    const castDelay = buf.readUInt16LE(o + 10);
    const afterDelay = buf.readUInt16LE(o + 12);
    const cost = buf.readUInt16LE(o + 14);
    const power = buf.readUInt16LE(o + 16);
    const nameOff = buf.readUInt16LE(o + 28);
    const descOff = buf.readUInt16LE(o + 30);
    entries.push({
      id: i,
      animation,
      flags,
      target,
      effect,
      element,
      range,
      shape,
      radius,
      castDelay,
      afterDelay,
      cost,
      power,
      name: readVfntCString(buf, nameOff),
      description: readVfntCString(buf, descOff),
    });
  }
  return {format: 'falcom-dt-magic', count: entries.length, entries};
}

export function parseQuartzDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 32 > buf.length) continue;
    const itemId = buf.readUInt16LE(o);
    const shopFlag = buf.readUInt16LE(o + 2);
    const sepithCost = [];
    for (let k = 0; k < 7; k++) sepithCost.push(buf.readUInt16LE(o + 4 + k * 2));
    const elemValues = [];
    for (let k = 0; k < 7; k++) elemValues.push(buf.readUInt16LE(o + 18 + k * 2));
    entries.push({index: i, itemId, shopFlag, sepithCost, elemValues});
  }
  return {format: 'falcom-dt-quartz', count: entries.length, entries};
}

export function parseBookDt(buf, fileName = '') {
  if (/t_book00\._dt$/i.test(fileName)) {
    const count = Math.floor(buf.length / 12);
    const entries = [];
    for (let i = 0; i < count; i++) {
      const o = i * 12;
      entries.push({
        index: i,
        itemId: buf.readUInt16LE(o),
        flags: buf.readUInt16LE(o + 2),
        bookFile: buf.readUInt16LE(o + 4),
        page: buf.readUInt16LE(o + 6),
        unk: buf.readUInt32LE(o + 8),
      });
    }
    return {format: 'falcom-dt-book-index', count: entries.length, entries};
  }
  const offsets = readOffsetHeader(buf);
  const pages = [];
  for (let i = 0; i + 1 < offsets.length; i += 2) {
    pages.push({
      page: i / 2,
      title: readVfntCString(buf, offsets[i]),
      body: readVfntCString(buf, offsets[i + 1]),
    });
  }
  return {format: 'falcom-dt-book', count: pages.length, pages};
}

export function parseBgmTblDt(buf) {
  check(buf.length % 16 === 0, `t_bgmtbl._dt 长度不是 16 的倍数: ${buf.length}`);
  const count = buf.length / 16;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const o = i * 16;
    const id = buf.readUInt16LE(o);
    const unk = buf.readUInt16LE(o + 2);
    const rawName = buf.subarray(o + 4, o + 12);
    const nul = rawName.indexOf(0);
    const file = rawName.subarray(0, nul >= 0 ? nul : 8).toString('ascii');
    const flags = buf.readUInt32LE(o + 12);
    entries.push({id, unk, file, flags});
  }
  return {format: 'falcom-dt-bgmtbl', count: entries.length, entries};
}

export function parseSeDt(buf) {
  check(buf.length % 12 === 0, `t_se._dt 长度不是 12 的倍数: ${buf.length}`);
  const count = buf.length / 12;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const o = i * 12;
    entries.push({
      id: buf.readUInt16LE(o),
      flags: buf.readUInt16LE(o + 2),
      fileIndex: buf.readUInt16LE(o + 4),
      volume: buf.readUInt16LE(o + 6),
      extra: buf.readUInt32LE(o + 8),
    });
  }
  return {format: 'falcom-dt-se', count: entries.length, entries};
}

export function parseWorldDt(buf) {
  check(buf.length % 12 === 0, `t_world._dt 长度不是 12 的倍数: ${buf.length}`);
  const count = buf.length / 12;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const o = i * 12;
    const scena = buf.readUInt32LE(o);
    if (scena === 0xffffffff) break;
    entries.push({
      index: i,
      scena,
      x: buf.readInt32LE(o + 4),
      y: buf.readInt32LE(o + 8),
    });
  }
  return {format: 'falcom-dt-world', count: entries.length, entries};
}

export function parseWorld2Dt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const start = offsets[i];
    const end = i + 1 < offsets.length ? offsets[i + 1] : buf.length;
    if (start >= end || start >= buf.length) continue;
    const slice = buf.subarray(start, end);
    const nul = slice.indexOf(0);
    const text = decodeVfntBytes(nul >= 0 ? slice.subarray(0, nul) : slice);
    entries.push({index: i, offset: start, byteLength: slice.length, text});
  }
  return {format: 'falcom-dt-world2', count: entries.length, entries};
}

export function parseMemoDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 6 > buf.length) continue;
    const id = buf.readUInt16LE(o);
    const flag = buf.readUInt16LE(o + 2);
    const textOff = buf.readUInt16LE(o + 4);
    entries.push({index: i, id, flag, text: readVfntCString(buf, textOff)});
  }
  return {format: 'falcom-dt-memo', count: entries.length, entries};
}

export function parseTitleDt(buf) {
  const sectionOffsets = readOffsetHeader(buf);
  const sections = [];
  for (let s = 0; s < sectionOffsets.length; s++) {
    const start = sectionOffsets[s];
    const end = s + 1 < sectionOffsets.length ? sectionOffsets[s + 1] : buf.length;
    if (start + 2 > end) continue;
    const firstStr = buf.readUInt16LE(start);
    const items = [];
    if (firstStr > start && firstStr <= end && (firstStr - start) % 2 === 0) {
      for (let p = start; p < firstStr; p += 2) {
        const strOff = buf.readUInt16LE(p);
        items.push(readVfntCString(buf, strOff));
      }
    }
    sections.push({section: s, offset: start, items});
  }
  return {format: 'falcom-dt-title', sectionCount: sections.length, sections};
}

export function parseCookDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 46 > buf.length) continue;
    const id = buf.readUInt16LE(o);
    const itemId = buf.readUInt16LE(o + 2);
    const nameOff = buf.readUInt16LE(o + 42);
    const descOff = buf.readUInt16LE(o + 44);
    entries.push({
      index: i,
      id,
      itemId,
      name: readVfntCString(buf, nameOff),
      description: readVfntCString(buf, descOff),
    });
  }
  return {format: 'falcom-dt-cook', count: entries.length, entries};
}

export function parseQuizDt(buf) {
  const offsets = readOffsetHeader(buf);
  const entries = [];
  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    if (o + 18 > buf.length) continue;
    const id = buf.readUInt16LE(o);
    const answer = buf.readUInt16LE(o + 2);
    const qOff = buf.readUInt16LE(o + 4);
    const choices = [
      readVfntCString(buf, buf.readUInt16LE(o + 6)),
      readVfntCString(buf, buf.readUInt16LE(o + 8)),
      readVfntCString(buf, buf.readUInt16LE(o + 10)),
      readVfntCString(buf, buf.readUInt16LE(o + 12)),
    ].filter(Boolean);
    const remarkOff = buf.readUInt16LE(o + 14);
    entries.push({
      index: i,
      id,
      answer,
      question: readVfntCString(buf, qOff),
      choices,
      remark: readVfntCString(buf, remarkOff),
    });
  }
  return {format: 'falcom-dt-quiz', count: entries.length, entries};
}

// Dispatch parser by filename (case-insensitive basename).
export function parseDtTable(buf, fileName = '') {
  const base = fileName.slice(fileName.lastIndexOf('/') + 1).slice(fileName.lastIndexOf('\\') + 1).toLowerCase();
  if (base === 't_name._dt' || base === 't_name2._dt') return parseNameDt(buf);
  if (base === 't_town._dt' || base === 't_town2._dt') return parseTownDt(buf);
  if (base === 't_quest._dt') return parseQuestDt(buf);
  if (base === 't_ittxt._dt' || base === 't_ittxt2._dt') return parseItemTextDt(buf);
  if (base === 't_item._dt' || base === 't_item2._dt') return parseItemDt(buf);
  if (base === 't_magic._dt') return parseMagicDt(buf);
  if (base === 't_quartz._dt') return parseQuartzDt(buf);
  if (/^t_book\d+\._dt$/.test(base)) return parseBookDt(buf, base);
  if (base === 't_bgmtbl._dt') return parseBgmTblDt(buf);
  if (base === 't_se._dt') return parseSeDt(buf);
  if (base === 't_world._dt') return parseWorldDt(buf);
  if (base === 't_world2._dt') return parseWorld2Dt(buf);
  if (base === 't_memo._dt') return parseMemoDt(buf);
  if (base === 't_title._dt') return parseTitleDt(buf);
  if (base === 't_cook2._dt') return parseCookDt(buf);
  if (/^t_quiz\d+\._dt$/.test(base)) return parseQuizDt(buf);
  throw new Error(`未提供专用解析器的 _dt 表: ${base || '(unnamed)'}`);
}

export const SUPPORTED_DT_PATTERN =
  /^(?:t_name2?|t_town2?|t_quest|t_ittxt2?|t_item2?|t_magic|t_quartz|t_book\d+|t_bgmtbl|t_se|t_world2?|t_memo|t_title|t_cook2|t_quiz\d+)\._dt$/i;
