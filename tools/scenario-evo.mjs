import {tokenizeEvoText} from './mbin.mjs';
import {decodeEvoTokens, decodeVfntBytes} from './vfnt-map.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const sjisDecoder = new TextDecoder('shift_jis', {fatal: false});

function readCStringBytes(buf, start, end = buf.length) {
  const nul = buf.indexOf(0, start);
  check(nul >= start && nul < end, `scenario 字符串缺少结尾 NUL @${start}`);
  return {raw: buf.subarray(start, nul), next: nul + 1};
}

function decodeAsciiOrSjis(raw) {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] >= 0x80) return sjisDecoder.decode(raw);
  }
  return raw.toString('ascii');
}

function decodeEvoStringTableEntry(raw) {
  // Some internal thread/camera dummy NPC names remain in halfwidth Shift-JIS katakana (0xA1..0xDF),
  // e.g. "ｴｽｶﾚｰﾀｽﾚｯﾄﾞ". Never allow ASCII letters (0x40..0x7E) here because VFNT 2-byte Chinese
  // characters use 0x40..0x7E as trail bytes (e.g. 0xB0 0x68 0xA4 0xCC = "溫斯").
  let pureHalfKana = raw.length > 0;
  let hasHalfKana = false;
  let hasDakuten = false;
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i];
    if (b >= 0xa1 && b <= 0xdf) {
      hasHalfKana = true;
      if (b === 0xde || b === 0xdf) hasDakuten = true;
    } else if (!((b >= 0x20 && b <= 0x39) || b === 0x2d || b === 0x5f)) {
      pureHalfKana = false;
      break;
    }
  }
  const vfnt = decodeVfntBytes(raw);
  const vfntAllCjk = vfnt.length > 0 && /^[\u3000-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF‧・]+$/.test(vfnt);
  if (pureHalfKana && hasHalfKana && (raw.length % 2 === 1 || ((hasDakuten || vfnt.includes('\u27E6')) && !vfntAllCjk))) {
    return sjisDecoder.decode(raw);
  }
  if (vfnt.includes('\u27E6')) return sjisDecoder.decode(raw);
  return vfnt;
}

function readEvoTextEnd(buf, start, end = buf.length) {
  let p = start;
  while (p < end) {
    const b = buf[p];
    if (b === 0x00) return p;
    if (b === 0x07) {
      p += 2; // color byte (may be 0x00!)
      continue;
    }
    if (b === 0x1f) {
      p += 3; // u16 item id (may contain 0x00!)
      continue;
    }
    p++;
  }
  throw new Error(`Evo 字符串缺少结尾 NUL @${start}`);
}

// Parse the Evolution localized string table located at u16(0x40) (`evoOff`).
export function parseEvoStringTable(buf, evoOff) {
  check(evoOff + 12 <= buf.length, `Evo 字符串表偏移越界 @${evoOff}`);
  const origMeta = buf.readUInt32LE(evoOff);
  const hash = buf.readUInt32LE(evoOff + 4);
  const count = buf.readUInt32LE(evoOff + 8);
  const tableBase = evoOff + 12;
  check(tableBase + count * 4 <= buf.length, `Evo 字符串表计数越界: ${count}`);

  const strings = [];
  for (let i = 0; i < count; i++) {
    const rel = buf.readUInt32LE(tableBase + i * 4);
    const abs = tableBase + rel;
    check(abs >= tableBase + count * 4 && abs < buf.length, `Evo 字符串项偏移越界 #${i}`);
    const nul = readEvoTextEnd(buf, abs, buf.length);
    const raw = buf.subarray(abs, nul);
    let text;
    try {
      text = decodeEvoTokens(tokenizeEvoText(raw).tokens);
    } catch {
      text = decodeVfntBytes(raw);
    }
    strings.push({
      index: i,
      relOffset: rel,
      byteLength: raw.length,
      text,
    });
  }
  return {offset: evoOff, origMeta, hash, count, strings};
}

// Parse ED6 3rd (both PC and PS Vita Evolution) scenario header & sections.
export function parseScenarioHeader(buf) {
  check(buf.length >= 100, 'Scenario 文件过短');
  const u16 = off => buf.readUInt16LE(off);
  const u32 = off => buf.readUInt32LE(off);

  const mapName = buf.subarray(0, 10).toString('latin1').replace(/\0.*$/, '');
  const location = buf.subarray(10, 24).toString('latin1').replace(/\0.*$/, '');
  const town = u16(24);
  const mapDefaultBgm = u16(26);
  const flags = u32(28);
  const itemUse = {script: u16(28), func: u16(30)};
  const includes = [];
  for (let i = 0; i < 8; i++) includes.push(u32(32 + i * 4));

  const evoOff = u16(64);
  const stringsOff = u16(90);
  const codeOff = u16(92);
  check(u16(94) === 0, 'Scenario 头部 0x5E 保留字段非零');
  const funcTableOff = u16(96);
  const funcTableSize = u16(98);

  check(
    codeOff >= 100 &&
      codeOff <= funcTableOff &&
      funcTableSize % 2 === 0 &&
      funcTableOff + funcTableSize <= stringsOff &&
      stringsOff + 10 <= buf.length,
    'Scenario 字符串或函数表越界'
  );
  const isEvo = evoOff >= stringsOff && evoOff + 12 <= buf.length;
  check(isEvo || evoOff === 0, `Scenario 0x40 字段异常: ${evoOff}`);

  const chOff = u16(66);
  const chCnt = u16(68);
  const cpOff = u16(70);
  const cpCnt = u16(72);
  const npcOff = u16(74);
  const npcCnt = u16(76);
  const monOff = u16(78);
  const monCnt = u16(80);
  const evtOff = u16(82);
  const evtCnt = u16(84);
  const lpOff = u16(86);
  const lpCnt = u16(88);

  check(chOff >= 100 && (chOff - 100) % 68 === 0, 'Scenario 入口表长度异常');
  const entryCount = (chOff - 100) / 68;

  // Verify section layout: Evolution appends a 0xFF sentinel byte after ch and cp tables.
  const sentinel = isEvo ? 1 : 0;
  check(chOff + chCnt * 4 + sentinel <= cpOff, 'Scenario ch/cp 偏移越界');
  check(cpOff + cpCnt * 4 + sentinel <= npcOff, 'Scenario cp/npc 偏移越界');
  check(npcOff + npcCnt * 32 <= monOff, 'Scenario npc/monster 偏移越界');
  check(monOff + monCnt * 28 <= evtOff, 'Scenario monster/event 偏移越界');
  check(evtOff + evtCnt * 32 <= lpOff, 'Scenario event/lookPoint 偏移越界');
  check(lpOff + lpCnt * 36 <= codeOff, 'Scenario lookPoint/code 偏移越界');

  const funcOffsets = [];
  for (let i = 0; i < funcTableSize; i += 2) {
    funcOffsets.push(u16(funcTableOff + i));
  }

  // Parse @FileName string table (between stringsOff and evoOff/EOF).
  const strEnd = isEvo ? evoOff : buf.length;
  check(buf.subarray(stringsOff, stringsOff + 10).toString('ascii') === '@FileName\0', 'Scenario 字符串区缺少 @FileName');
  const rawStringTable = [];
  for (let p = stringsOff + 10; p < strEnd; ) {
    const nul = buf.indexOf(0, p);
    if (nul < 0 || nul >= strEnd) break;
    rawStringTable.push(
      nul === p ? '' : isEvo ? decodeEvoStringTableEntry(buf.subarray(p, nul)) : decodeAsciiOrSjis(buf.subarray(p, nul))
    );
    p = nul + 1;
  }
  const stringTable = rawStringTable.filter(Boolean);

  const evoTable = isEvo ? parseEvoStringTable(buf, evoOff) : null;

  const i16 = off => buf.readInt16LE(off);
  const i32 = off => buf.readInt32LE(off);

  // Parse Entry list (68 bytes each, starting at offset 100).
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    const o = 100 + i * 68;
    entries.push({
      index: i,
      pos: {x: i32(o), y: i32(o + 4), z: i32(o + 8)},
      chr: u16(o + 12),
      angle: i16(o + 14),
      camFrom: {x: i32(o + 16), y: i32(o + 20), z: i32(o + 24)},
      camAt: {x: i32(o + 28), y: i32(o + 32), z: i32(o + 36)},
      camZoom: i32(o + 40),
      camPers: i32(o + 44),
      camDeg: i16(o + 48),
      camLimit: [i16(o + 50), i16(o + 52)],
      north: i16(o + 54),
      flags: u16(o + 56),
      town: u16(o + 58),
      init: {script: u16(o + 60), func: u16(o + 62)},
      reinit: {script: u16(o + 64), func: u16(o + 66)},
    });
  }

  // Parse character / monster chip tables.
  const ch = [];
  for (let i = 0; i < chCnt; i++) ch.push(u32(chOff + i * 4));
  const cp = [];
  for (let i = 0; i < cpCnt; i++) cp.push(u32(cpOff + i * 4));

  // Parse NPC placement list (32 bytes each, ED6 3rd layout).
  const npcs = [];
  for (let i = 0; i < npcCnt; i++) {
    const o = npcOff + i * 32;
    const x = i32(o);
    const y = i32(o + 4);
    const z = i32(o + 8);
    const cpIdx = u16(o + 16);
    const chIdx = u16(o + 20);
    const init = {script: u16(o + 24), func: u16(o + 26)};
    const talk = {script: u16(o + 28), func: u16(o + 30)};
    npcs.push({
      index: i,
      name: rawStringTable[i] ?? null,
      x,
      y,
      z,
      pos: {x, y, z},
      angle: i16(o + 12),
      unk: u16(o + 14),
      cp: cpIdx,
      frame: u16(o + 18),
      ch: chIdx,
      chipIndex: chIdx,
      chFileId: chIdx < ch.length ? ch[chIdx] : null,
      cpFileId: cpIdx < cp.length ? cp[cpIdx] : null,
      flags: u16(o + 22),
      init,
      talk,
      initScript: init.script,
      initFunc: init.func,
      talkScript: talk.script,
      talkFunc: talk.func,
    });
  }

  // Parse Monster placement list (28 bytes each, ED6 3rd layout).
  const monsters = [];
  for (let i = 0; i < monCnt; i++) {
    const o = monOff + i * 28;
    const chipIdx = u16(o + 14);
    monsters.push({
      index: i,
      name: rawStringTable[npcCnt + i] ?? null,
      pos: {x: i32(o), y: i32(o + 4), z: i32(o + 8)},
      angle: i16(o + 12),
      chip: chipIdx,
      chFileId: chipIdx < ch.length ? ch[chipIdx] : null,
      flags: u16(o + 16),
      unk2: i32(o + 18),
      battleId: u16(o + 22),
      flag: u16(o + 24),
      unk3: u16(o + 26),
    });
  }

  // Parse Event trigger boxes (32 bytes each).
  const events = [];
  for (let i = 0; i < evtCnt; i++) {
    const o = evtOff + i * 32;
    events.push({
      index: i,
      pos1: {x: i32(o), y: i32(o + 4), z: i32(o + 8)},
      pos2: {x: i32(o + 12), y: i32(o + 16), z: i32(o + 20)},
      flags: u16(o + 24),
      func: {script: u16(o + 26), func: u16(o + 28)},
      unk1: u16(o + 30),
    });
  }

  // Parse LookPoints (36 bytes each).
  const lookPoints = [];
  for (let i = 0; i < lpCnt; i++) {
    const o = lpOff + i * 36;
    lookPoints.push({
      index: i,
      pos: {x: i32(o), y: i32(o + 4), z: i32(o + 8)},
      radius: i32(o + 12),
      bubblePos: {x: i32(o + 16), y: i32(o + 20), z: i32(o + 24)},
      flags: u16(o + 28),
      func: {script: u16(o + 30), func: u16(o + 32)},
      unk1: u16(o + 34),
    });
  }

  const functions = funcOffsets.map((offset, index) => {
    const nextOffset = index + 1 < funcOffsets.length ? funcOffsets[index + 1] : funcTableOff;
    return {index, offset, endOffset: nextOffset, byteLength: Math.max(0, nextOffset - offset)};
  });

  return {
    format: isEvo ? 'falcom-ed6-3rd-evo-scenario' : 'falcom-ed6-3rd-pc-scenario',
    isEvo,
    byteLength: buf.length,
    mapName,
    location,
    town,
    mapDefaultBgm,
    flags,
    itemUse,
    includes,
    activeIncludes: includes.filter(id => id !== 0 && id !== 0xffffffff),
    counts: {
      entries: entryCount,
      ch: chCnt,
      cp: cpCnt,
      npcs: npcCnt,
      monsters: monCnt,
      events: evtCnt,
      lookPoints: lpCnt,
      functions: funcOffsets.length,
      strings: stringTable.length,
      evoStrings: evoTable ? evoTable.count : 0,
    },
    offsets: {
      entries: 100,
      ch: chOff,
      cp: cpOff,
      npcs: npcOff,
      monsters: monOff,
      events: evtOff,
      lookPoints: lpOff,
      code: codeOff,
      funcTable: funcTableOff,
      strings: stringsOff,
      evoStrings: isEvo ? evoOff : null,
    },
    entries,
    ch,
    cp,
    npcs,
    monsters,
    events,
    lookPoints,
    functions,
    stringTable,
    evoTable,
  };
}

// ---------- ED6 3rd Evolution Bytecode Disassembler (from Calmare 3rd.yml) ----------

const BIN_OPS = {
  0x02: '==', 0x03: '!=', 0x04: '<', 0x05: '>', 0x06: '<=', 0x07: '>=',
  0x09: '&&', 0x0a: '&', 0x0b: '|', 0x0c: '+', 0x0d: '-', 0x0f: '^',
  0x10: '*', 0x11: '/', 0x12: '%',
};
const UN_OPS = {0x08: '!', 0x0e: '-', 0x1d: '~'};
const ASS_OPS = {
  0x13: '=', 0x14: '*=', 0x15: '/=', 0x16: '%=', 0x17: '+=',
  0x18: '-=', 0x19: '&=', 0x1a: '^=', 0x1b: '|=',
};

// Compact instruction descriptors matching third_party/Calmare/themelios-gamedata/data/3rd.yml (index = opcode 0x00..0xFF).
// Each entry is either null, ['Name', ...argSpecs], or {match: [headSpecs, casesArray]}.
const INSN_TABLE = [
  null, // 0x00
  ['Return'], // 0x01
  ['If', 'Expr', 'Label'], // 0x02
  ['Goto', 'Label'], // 0x03
  ['Switch', 'Expr', 'SwitchTable', 'Label'], // 0x04
  ['Call', 'u24'], // 0x05
  ['NewScene', 'u32', 'u8', 'u8', 'u8'], // 0x06
  ['Hcf'], // 0x07
  ['Sleep', 'u32'], // 0x08
  ['SystemFlagsSet', 'u32'], // 0x09
  ['SystemFlagsUnset', 'u32'], // 0x0A
  ['FadeOut', 'u32', 'u32', 'u8'], // 0x0B
  ['FadeIn', 'u32', 'u32'], // 0x0C
  ['FadeWait'], // 0x0D
  ['CrossFade', 'u32'], // 0x0E
  ['ED6Battle', 'u32', 'u32', 'u8', 'u16', 'u8'], // 0x0F
  ['EntranceSetDisabled', 'u8', 'u8'], // 0x10
  ['Fog', 'u24', 'i32', 'i32', 'i32'], // 0x11
  ['ED6_12', 'i32', 'i32', 'i32'], // 0x12
  ['PlaceSetName', 'u16'], // 0x13
  ['BlurOn', 'u32', 'u32', 'u32', 'u8', 'u32'], // 0x14
  ['BlurOff', 'u32'], // 0x15
  {match: [[], [['MapHide'], ['MapShow'], ['MapSet', 'i32', 'Pos2', 'u32']]]}, // 0x16
  ['Save', 'EvoSave'], // 0x17
  ['_18', 'u8', 'u8', 'u8'], // 0x18
  ['EventBegin', 'u8'], // 0x19
  ['EventEnd', 'u8'], // 0x1A
  ['EntranceSetFunc', 'u8', 'u24'], // 0x1B
  ['ED6_1C', 'u8', 'u24'], // 0x1C
  ['BgmPlay', 'u8'], // 0x1D
  ['BgmResume'], // 0x1E
  ['BgmVolume', 'u8', 'u32'], // 0x1F
  ['BgmStop', 'u32'], // 0x20
  ['BgmWait'], // 0x21
  ['SoundPlay', 'u16', 'u8', 'u8'], // 0x22
  ['SoundStop', 'u16'], // 0x23
  ['SoundSetVolume', 'u16', 'u8'], // 0x24
  ['SoundPlayContinuously', 'u16', 'Pos3', 'u32', 'u32', 'u8', 'u32'], // 0x25
  ['SoundLoad', 'u16'], // 0x26
  null, // 0x27
  {match: [['u16'], [null, ['QuestTaskSet', 'u16'], ['QuestTaskUnset', 'u16'], ['QuestFlagsUnset', 'u8'], ['QuestFlagsSet', 'u8']]]}, // 0x28
  {match: [['u16'], [['QuestFlagsGet', 'u8'], ['QuestTaskGet', 'u16']]]}, // 0x29
  ['QuestList', 'QuestList'], // 0x2A
  ['QuestBonusBp', 'u16', 'u16'], // 0x2B
  ['QuestBonusMira', 'u16', 'u16'], // 0x2C
  ['PartyAdd', 'u8', 'u8', 'u8'], // 0x2D
  ['PartyRemove', 'u8', 'u8'], // 0x2E
  ['PartyClear'], // 0x2F
  ['_30', 'u8'], // 0x30
  ['PartySetAttr', 'u8', 'u8', 'u16'], // 0x31
  null, // 0x32
  null, // 0x33
  ['PartyAddArt', 'u8', 'u16'], // 0x34
  ['PartyAddCraft', 'u8', 'u16'], // 0x35
  ['PartyAddSCraft', 'u8', 'u16'], // 0x36
  ['PartySetSlot', 'u8', 'u8', 'ScPartySetSlot'], // 0x37
  ['SepithAdd', 'u8', 'u16'], // 0x38
  ['SepithRemove', 'u8', 'u16'], // 0x39
  ['MiraAdd', 'u16'], // 0x3A
  ['MiraRemove', 'u16'], // 0x3B
  ['BpAdd', 'u16'], // 0x3C
  ['BpRemove', 'u16'], // 0x3D
  ['ItemAdd', 'u16', 'u16'], // 0x3E
  ['ItemRemove', 'u16', 'u16'], // 0x3F
  ['ItemHas', 'u16', 'u8'], // 0x40
  ['PartyEquip', 'u8', 'u16', 'u8'], // 0x41
  ['PartyPosition', 'u8'], // 0x42
  ['ForkFunc', 'u16', 'u8', 'u24'], // 0x43
  ['ForkQuit', 'u16', 'u8'], // 0x44
  ['Fork', 'u16', 'u16', 'Fork'], // 0x45
  ['ForkLoop', 'u16', 'u16', 'ForkLoop'], // 0x46
  ['ForkWait', 'u16', 'u16'], // 0x47
  ['NextFrame'], // 0x48
  ['Event', 'u24'], // 0x49
  ['_Char4A', 'u16', 'u8'], // 0x4A
  ['_Char4B', 'u16', 'u8'], // 0x4B
  null, // 0x4C
  ['Var', 'u16', 'Expr'], // 0x4D
  null, // 0x4E
  ['Attr', 'u8', 'Expr'], // 0x4F
  null, // 0x50
  ['CharAttr', 'u24', 'Expr'], // 0x51
  ['TextStart', 'u16'], // 0x52
  ['TextEnd', 'u16'], // 0x53
  ['TextMessage', 'Text'], // 0x54
  null, // 0x55
  ['TextClose', 'u8'], // 0x56
  ['MenuSetTitle', 'u16', 'u16', 'u16', 'TString'], // 0x57
  ['TextWait'], // 0x58
  ['_59'], // 0x59
  ['TextSetPos', 'i16', 'i16', 'i16', 'i16'], // 0x5A
  ['TextTalk', 'u16', 'Text'], // 0x5B
  ['TextTalkNamed', 'u16', 'TString', 'Text'], // 0x5C
  ['Menu', 'u16', 'i16', 'i16', 'u8', 'Menu'], // 0x5D
  ['MenuWait', 'u16'], // 0x5E
  ['MenuClose', 'u16'], // 0x5F
  ['TextSetName', 'TString'], // 0x60
  ['CharName2', 'u16'], // 0x61
  ['Emote', 'u16', 'i32', 'i32', 'u8', 'u8', 'u32', 'u8'], // 0x62
  ['EmoteStop', 'u16'], // 0x63
  ['LookPointFlagsSet', 'u8', 'u16'], // 0x64
  ['LookPointFlagsUnset', 'u8', 'u16'], // 0x65
  ['CamChangeAxis', 'u16'], // 0x66
  ['CamSetDistance', 'Pos3', 'u32'], // 0x67
  null, // 0x68
  ['CamLookChar', 'u16', 'u32'], // 0x69
  ['_Char6A', 'u16'], // 0x6A
  ['CamZoom', 'i32', 'u32'], // 0x6B
  ['CamRotate', 'i32', 'u32'], // 0x6C
  ['CamLookPos', 'Pos3', 'u32'], // 0x6D
  ['CamPers', 'i32', 'u32'], // 0x6E
  ['ObjFrame', 'u16', 'u32'], // 0x6F
  ['ED6ObjPlay', 'u16', 'u32'], // 0x70
  ['ObjFlagsSet', 'u8', 'u32'], // 0x71
  ['ObjFlagsUnset', 'u8', 'u32'], // 0x72
  ['ObjWait', 'u16'], // 0x73
  ['_74', 'u16', 'u32', 'u16'], // 0x74
  ['_75', 'u8', 'u32', 'u8'], // 0x75
  ['_76', 'u16', 'u32', 'u16', 'i32', 'i32', 'i32', 'u8', 'u8'], // 0x76
  ['MapColor', 'u32', 'u32'], // 0x77
  ['_78', 'u24'], // 0x78
  ['_79', 'u8', 'u16'], // 0x79
  ['_7A', 'u8', 'u16'], // 0x7A
  ['_7B'], // 0x7B
  ['Shake', 'u32', 'u32', 'u32', 'u32'], // 0x7C
  {match: [[], [['_7D_0', 'u16', 'u16', 'u16'], ['_7D_1', 'u16', 'u16', 'u16']]]}, // 0x7D
  ['_7E', 'i16', 'i16', 'i16', 'u8', 'u32'], // 0x7E
  ['EffLoad', 'u8', 'String'], // 0x7F
  ['EffPlay', 'u8', 'u8', 'u16', 'Pos3', 'i16', 'i16', 'i16', 'u32', 'u32', 'u32', 'u16', 'Pos3', 'u32'], // 0x80
  ['EffPlay2', 'u8', 'u8', 'u8', 'String', 'Pos3', 'i16', 'i16', 'i16', 'u32', 'u32', 'u32', 'u32'], // 0x81
  ['EffStop', 'u8', 'u8'], // 0x82
  ['_83', 'u8', 'u8'], // 0x83
  ['EffUnload', 'u8'], // 0x84
  ['_85', 'u16'], // 0x85
  ['CharSetChipBase', 'u16', 'u16'], // 0x86
  ['CharSetChipPattern', 'u16', 'u16'], // 0x87
  ['CharSetPos', 'u16', 'Pos3', 'i16'], // 0x88
  ['CharSetPos2', 'u16', 'Pos3', 'i16'], // 0x89
  ['CharTurnToChar', 'u16', 'u16', 'u16'], // 0x8A
  ['CharTurnToPos', 'u16', 'Pos2', 'u16'], // 0x8B
  ['CharTurnTo', 'u16', 'i16', 'u16'], // 0x8C
  ['CharIdle', 'u16', 'Pos2', 'Pos2', 'u32'], // 0x8D
  ['CharWalkToPos', 'u16', 'Pos3', 'u32', 'u8'], // 0x8E
  ['CharWalkToPos2', 'u16', 'Pos3', 'u32', 'u8'], // 0x8F
  ['_Char90', 'u16', 'Pos3', 'u32', 'u8'], // 0x90
  ['_Char91', 'u16', 'Pos3', 'u32', 'u8'], // 0x91
  ['CharWalkToChar', 'u16', 'u16', 'i32', 'u32', 'u8'], // 0x92
  ['CharWalkToChar2', 'u16', 'u16', 'i32', 'u32', 'u8'], // 0x93
  ['_94', 'u8', 'u16', 'i16', 'i32', 'u32', 'u8'], // 0x94
  ['CharJump', 'u16', 'Pos3', 'u32', 'u32'], // 0x95
  ['_Char96', 'u16', 'Pos3', 'i32', 'i32'], // 0x96
  ['_Char97', 'u16', 'Pos2', 'i32', 'u32', 'u16'], // 0x97
  {match: [[], [['CharPathNew', 'u16'], ['CharPathAdd', 'Pos3'], ['CharPathRun', 'u16', 'u32', 'u8']]]}, // 0x98
  ['CharAnimation', 'u16', 'u8', 'u8', 'u32'], // 0x99
  ['CharFlagsSet', 'u16', 'u16'], // 0x9A
  ['CharFlagsUnset', 'u16', 'u16'], // 0x9B
  ['CharFlags2Set', 'u16', 'u16'], // 0x9C
  ['CharFlags2Unset', 'u16', 'u16'], // 0x9D
  ['CharShake', 'u16', 'u32', 'u32', 'u32', 'u32'], // 0x9E
  ['CharColor', 'u16', 'u32', 'u32'], // 0x9F
  ['_A0', 'u16', 'u32', 'u8', 'u8', 'u8'], // 0xA0
  ['CharAttachObj', 'u16', 'u16'], // 0xA1
  ['FlagSet', 'u16'], // 0xA2
  ['FlagUnset', 'u16'], // 0xA3
  null, // 0xA4
  ['FlagWaitSet', 'u16'], // 0xA5
  ['FlagWaitUnset', 'u16'], // 0xA6
  ['VarWait', 'u16', 'u16'], // 0xA7
  null, // 0xA8
  ['ShopOpen', 'u8'], // 0xA9
  {match: [[], [['MonumentOpen', 'u8', 'u8', 'u8'], ['MonumentDisable', 'u8', 'u8', 'u8'], ['MonumentEnable', 'u8', 'u8', 'u8']]]}, // 0xAA
  null, // 0xAB
  ['RecipeLearn', 'u16'], // 0xAC
  ['ImageShow', 'u32', 'u16', 'u16', 'u32'], // 0xAD
  ['ImageHide', 'u32'], // 0xAE
  ['QuestSubmit', 'u8', 'u16'], // 0xAF
  ['_ObjB0', 'u16', 'u8'], // 0xB0
  ['OpLoad', 'String'], // 0xB1
  {match: [[], [['TriggerFlagsSet', 'u8', 'u16'], ['TriggerFlagsUnset', 'u8', 'u16']]]}, // 0xB2
  {match: [[], [['VideoPlay', 'String', 'u16', 'u16'], ['VideoEnd', 'String', 'u16', 'u16']]]}, // 0xB3
  ['ReturnToTitle', 'u8'], // 0xB4
  ['_B6', 'u8'], // 0xB5
  ['_B7', 'u16', 'u8'], // 0xB6
  ['_B8', 'u8'], // 0xB7
  ['ItemUse', 'u16', 'u16'], // 0xB8
  ['PartyHasSpell', 'u8', 'u16'], // 0xB9
  ['PartyHasSlot', 'u8', 'u8'], // 0xBA
  ['PartySetPortrait', 'u8', 'u8', 'u8', 'u8', 'u8', 'u8'], // 0xBB
  ['_BC', 'u8', 'u8', 'u16'], // 0xBC
  ['PartySetPortraitFinish'], // 0xBD
  ['_BE', 'u8', 'u8', 'u8', 'u8', 'u16', 'u16', 'u8', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'], // 0xBE
  ['_BF', 'u8', 'u8', 'u8', 'u8', 'u16'], // 0xBF
  ['Minigame', 'u8', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'], // 0xC0
  ['_C1', 'u16', 'u32'], // 0xC1
  ['Tc_C2', 'u8', 'u8'], // 0xC2
  null, // 0xC3
  {match: [[], [['_C4_0', 'u32'], ['_C4_1', 'u32']]]}, // 0xC4
  ['VisShow', 'u8', 'i16', 'i16', 'u16', 'u16', 'i16', 'i16', 'u16', 'u16', 'i16', 'i16', 'u16', 'u16', 'u32', 'u8', 'String'], // 0xC5
  ['VisSet', 'u8', 'u8', 'i32', 'i32', 'i32'], // 0xC6
  {match: [[], [['VisWait', 'u8', 'u8'], ['VisHide', 'u8', 'u8']]]}, // 0xC7
  ['_C8', 'u16', 'u16', 'String', 'u8', 'u16'], // 0xC8
  ['PartySelect', 'u16', 'PartySelectMandatory', 'PartySelectOptional'], // 0xC9
  ['_CA', 'u8', 'u8', 'i32', 'u32'], // 0xCA
  ['CharInSlot', 'u8', 'u8'], // 0xCB
  {match: [[], [['ED6MenuNew', 'u8', 'u16', 'u16', 'u8'], ['MenuAdd', 'u8', 'TString'], ['ED6MenuShow', 'u8'], ['MenuSetDisabled', 'u8', 'u8']]]}, // 0xCC
  ['_CD', 'u16'], // 0xCD
  ['Global', 'u8', 'Expr'], // 0xCE
  ['_CF', 'u16', 'u8', 'String'], // 0xCF
  ['_D0', 'i32', 'u32'], // 0xD0
  ['_D1', 'u16', 'i32', 'i32', 'i32', 'u32'], // 0xD1
  ['ED6LoadChip', 'u32', 'u32', 'u8'], // 0xD2
  ['UnloadChip', 'u8'], // 0xD3
  ['PartyGetAttr', 'u8', 'u8'], // 0xD4
  ['PartyGetEquipped', 'u8', 'u8'], // 0xD5
  ['_D6', 'u8'], // 0xD6
  ['_D7', 'u8', 'u32', 'u16'], // 0xD7
  ['_D8', 'u8', 'u16'], // 0xD8
  {match: [[], [['CutOnShow', 'String'], ['CutInHide']]]}, // 0xD9
  ['_DA'], // 0xDA
  {match: [[], [['TcTeamMemberEnable', 'u8'], ['TcTeamMemberDisable', 'u8'], ['TcTeamMember_2', 'u8']]]}, // 0xDB
  {match: [[], [['TcTeamUse', 'u8'], ['TcTeamAddMember', 'u8', 'u8'], ['TcTeamClear', 'u8']]]}, // 0xDC
  ['TcOrganizeTeams', 'u8', 'u8', 'u8', 'u32', 'u32', 'u32', 'u32'], // 0xDD
  ['Tc_DE', 'u8', 'u32'], // 0xDE
  ['Tc_DF', 'u8', 'u16'], // 0xDF
  ['Tc_E0', 'u16', 'u8', 'u8'], // 0xE0
  ['IndexInTeam', 'u8', 'u8'], // 0xE1
  {match: [[], [['Tc_E2_0', 'u8'], ['Tc_E2_1'], null, ['Tc_E2_3', 'u8'], ['Tc_E2_4', 'u8'], ['Tc_E2_5', 'u16', 'u16', 'u16'], null, ['Tc_E2_7'], ['Tc_E2_8'], ['Tc_E2_9', 'u8'], ['Tc_E2_10'], ['Tc_E2_11', 'u8']]]}, // 0xE2
  {match: [[], [['TcEpisodeStart', 'u8', 'u32', 'u8'], ['TcEpisodeEnd', 'u8'], null, null, ['TcEpisode_4', 'u8']]]}, // 0xE3
  null, // 0xE4
  {match: [[], [['Tc_E5_0', 'u8', 'u8', 'u16', 'u16'], ['Tc_E5_1', 'u8', 'u8', 'u16', 'u16'], ['Tc_E5_2', 'u8', 'u8', 'u32']]]}, // 0xE5
  {match: [[], [['Tc_E6_0', 'u8'], ['Tc_E6_1', 'u8'], ['Tc_E6_2']]]}, // 0xE6
  ['Tc_E7', 'u8', 'u8', 'u32', 'u32'], // 0xE7
  ['Sc_DB'], // 0xE8
  ['Sc_DC'], // 0xE9
  ['SaveClearData'], // 0xEA
  ['PlaceSetNameString', 'TString'], // 0xEB
  null, // 0xEC
  ['_E0', 'u8', 'Pos3'], // 0xED
  null, // 0xEE
  null, // 0xEF
  ['_E3', 'u8', 'u16', 'u8'], // 0xF0
  ['_E4', 'u8', 'u16'], // 0xF1
  ['TcEvo_F2', 'u16', 'u8', 'u16', 'u16'], // 0xF2
  ['EvoVisLipSync', 'u8', 'u8'], // 0xF3
  null, // 0xF4
  ['_E8', 'u32'], // 0xF5
  null, // 0xF6
  ['ScAchievement', 'u8', 'u16', 'u8'], // 0xF7
  ['_EB', 'u16'], // 0xF8
  ['TcEvo_F9', 'u16', 'u8'], // 0xF9
  ['TcEvo_FA', 'u16', 'u32'], // 0xFA
  ['TcEvo_FB', 'u8', 'u16', 'u8'], // 0xFB
  ['TcEvo_FC', 'u8', 'u8'], // 0xFC
  ['EvoVoiceLine', 'u16'], // 0xFD
  ['Evo_E6', 'u8', 'u16', 'Text'], // 0xFE (Evo localized item-get TextMessage: evoRef + itemId + padded Text)
  null, // 0xFF
];

// Decode an inline TString or Evolution 0xDB-patched localized string reference.
function decodeScenarioTString(raw, evoTable) {
  if (evoTable && raw.length >= 2 && raw[1] === 0xdb) {
    let allDb = true;
    for (let i = 1; i < raw.length; i++) {
      if (raw[i] !== 0xdb) {
        allDb = false;
        break;
      }
    }
    if (allDb && raw[0] >= 1) {
      const idx = raw[0];
      // Evolution patches inline strings with a 1-based u8 index (since 0x00 terminates C strings) + 0xDB padding.
      const resolved = evoTable.strings[idx - 1]?.text ?? null;
      return {evoRef: idx, text: resolved ?? `⟦evo:${idx}⟧`};
    }
  }
  return {evoRef: null, text: decodeAsciiOrSjis(raw)};
}

// Disassemble a byte range [start, end) of ED6 3rd Evolution scenario bytecode.
export function disassembleRange(buf, start, end, {isEvo = true, evoTable = null} = {}) {
  let pos = start;
  const insns = [];

  function u8() {
    check(pos < end, `字节码截断 @${pos}`);
    return buf[pos++];
  }
  function u16() {
    check(pos + 2 <= end, `字节码截断 u16 @${pos}`);
    const v = buf.readUInt16LE(pos);
    pos += 2;
    return v;
  }
  function i16() {
    check(pos + 2 <= end, `字节码截断 i16 @${pos}`);
    const v = buf.readInt16LE(pos);
    pos += 2;
    return v;
  }
  function u24() {
    check(pos + 3 <= end, `字节码截断 u24 @${pos}`);
    const v = buf.readUInt16LE(pos) | (buf[pos + 2] << 16);
    pos += 3;
    return v;
  }
  function u32() {
    check(pos + 4 <= end, `字节码截断 u32 @${pos}`);
    const v = buf.readUInt32LE(pos);
    pos += 4;
    return v;
  }
  function i32() {
    check(pos + 4 <= end, `字节码截断 i32 @${pos}`);
    const v = buf.readInt32LE(pos);
    pos += 4;
    return v;
  }

  function readCString() {
    const nul = buf.indexOf(0, pos);
    check(nul >= pos && nul < end, `字节码字符串未终止 @${pos}`);
    const raw = buf.subarray(pos, nul);
    pos = nul + 1;
    return raw;
  }

  function readTextPages() {
    const pages = [];
    while (true) {
      let pageBuf = [];
      let more = false;
      while (true) {
        const b = u8();
        if (b === 0x00) {
          more = false;
          break;
        }
        if (b === 0x03) {
          more = true;
          break;
        }
        if (b === 0x01) {
          pageBuf.push(0x0a);
          continue;
        }
        if (b === 0x02) continue;
        if (b === 0x07) {
          u8(); // color
          continue;
        }
        if (b === 0x1f) {
          u16(); // item id
          continue;
        }
        if (b < 0x20) continue;
        pageBuf.push(b);
      }
      const raw = Buffer.from(pageBuf);
      pages.push(decodeAsciiOrSjis(raw));
      if (!more) break;
    }
    return pages;
  }

  function readExpr() {
    const ops = [];
    while (true) {
      const op = u8();
      if (op === 0x01) break;
      if (op === 0x00) ops.push({op: 'const', value: u32()});
      else if (op === 0x1c) ops.push({op: 'insn', value: readInsn()});
      else if (op === 0x1e) ops.push({op: 'flag', id: u16()});
      else if (op === 0x1f) ops.push({op: 'var', id: u16()});
      else if (op === 0x20) ops.push({op: 'attr', id: u8()});
      else if (op === 0x21) ops.push({op: 'charAttr', charId: u16(), attr: u8()});
      else if (op === 0x22) ops.push({op: 'rand'});
      else if (op === 0x23) ops.push({op: 'global', id: u8()});
      else if (BIN_OPS[op]) ops.push({op: 'bin', sym: BIN_OPS[op]});
      else if (UN_OPS[op]) ops.push({op: 'un', sym: UN_OPS[op]});
      else if (ASS_OPS[op]) ops.push({op: 'ass', sym: ASS_OPS[op]});
      else throw new Error(`未知表达式操作码 0x${op.toString(16)} @${pos - 1}`);
    }
    return ops;
  }

  function readArg(spec, args) {
    switch (spec) {
      case 'u8': return u8();
      case 'u16': return u16();
      case 'i16': return i16();
      case 'u24': return u24();
      case 'u32': return u32();
      case 'i32': return i32();
      case 'const0': {
        const v = u8();
        check(v === 0, `期望常量 0，实际 ${v} @${pos - 1}`);
        return 0;
      }
      case 'Label': return {label: u16()};
      case 'Pos2': return [i32(), i32()];
      case 'Pos3': return [i32(), i32(), i32()];
      case 'String': return decodeAsciiOrSjis(readCString());
      case 'TString': return decodeScenarioTString(readCString(), evoTable);
      case 'Menu': {
        const raw = readCString();
        const dec = decodeScenarioTString(raw, evoTable);
        return {
          evoRef: dec.evoRef,
          options: dec.text.split(/\x01|\n/).filter(s => s.length > 0),
          text: dec.text,
        };
      }
      case 'Text': return readTextPages();
      case 'Expr': return readExpr();
      case 'EvoSave': return isEvo ? u8() : null;
      case 'ScPartySetSlot': {
        const slot = args[1];
        return slot >= 0x7f && slot <= 0xfe ? u8() : 0;
      }
      case 'SwitchTable': {
        const count = u16();
        const cases = [];
        for (let i = 0; i < count; i++) cases.push({value: u16(), label: u16()});
        return cases;
      }
      case 'QuestList': {
        const ids = [];
        while (true) {
          const q = u16();
          if (q === 0xffff) break;
          ids.push(q);
        }
        return ids;
      }
      case 'PartySelectMandatory': return [u16(), u16(), u16(), u16()];
      case 'PartySelectOptional': {
        const ids = [];
        while (true) {
          const q = u16();
          if (q === 0xffff) break;
          ids.push(q);
        }
        return ids;
      }
      case 'Fork': {
        const len = u8();
        const subEnd = pos + len;
        const body = [];
        while (pos < subEnd) body.push(readInsn());
        check(pos === subEnd, `Fork 长度越界 @${pos}`);
        if (len > 0) check(u8() === 0, `Fork 缺少结尾 0 @${pos - 1}`);
        return body;
      }
      case 'ForkLoop': {
        const len = u8();
        const subStart = pos;
        const subEnd = pos + len;
        const body = [];
        while (pos < subEnd) body.push(readInsn());
        check(pos === subEnd, `ForkLoop 长度越界 @${pos}`);
        const nextFrame = readInsn();
        const loopGoto = readInsn();
        check(
          nextFrame.name === 'NextFrame' && loopGoto.name === 'Goto' && loopGoto.args[0]?.label === subStart,
          `ForkLoop 尾指令异常 @${pos}`
        );
        return body;
      }
      default:
        throw new Error(`未知参数类型 ${spec}`);
    }
  }

  function readInsn() {
    const offset = pos;
    const op = u8();
    const spec = INSN_TABLE[op];
    check(spec !== null && spec !== undefined, `未知操作码 0x${op.toString(16).padStart(2, '0')} @${offset}`);
    const args = [];
    if (Array.isArray(spec)) {
      const [name, ...argSpecs] = spec;
      for (const s of argSpecs) args.push(readArg(s, args));
      return {offset, op, name, args};
    }
    const [headSpecs, cases] = spec.match;
    for (const s of headSpecs) args.push(readArg(s, args));
    const sub = u8();
    const subSpec = cases[sub];
    check(subSpec, `未知子操作码 0x${op.toString(16)}:${sub} @${offset}`);
    const [name, ...subArgs] = subSpec;
    for (const s of subArgs) args.push(readArg(s, args));
    return {offset, op, sub, name, args};
  }

  while (pos < end) {
    insns.push(readInsn());
  }
  check(pos === end, `函数反汇编越界: pos=${pos} != end=${end}`);
  return insns;
}

// Parse full Evolution scenario file: header + all functions disassembled + dialogue/script events extracted.
export function parseEvoScenario(buf, {disassemble = true} = {}) {
  const header = parseScenarioHeader(buf);
  if (!disassemble) return header;

  const functions = [];
  const dialogueRefs = [];
  const menus = [];
  const bgms = new Set();
  const scenes = new Set();
  const videos = [];
  const flagsSet = new Set();
  const flagsUnset = new Set();
  const flagsChecked = new Set();
  const battles = new Set();
  const sounds = new Set();

  function collectFlagsFromExpr(expr) {
    if (!Array.isArray(expr)) return;
    for (const atom of expr) {
      if (atom && atom.op === 'Flag' && Number.isInteger(atom.value)) {
        flagsChecked.add(atom.value);
      }
    }
  }

  function scanInsnMeta(insn) {
    if (insn.name === 'FlagSet') flagsSet.add(insn.args[0]);
    else if (insn.name === 'FlagUnset') flagsUnset.add(insn.args[0]);
    else if (insn.name === 'FlagWait') flagsChecked.add(insn.args[0]);
    else if (insn.name === 'Battle' && Number.isInteger(insn.args[0])) battles.add(insn.args[0]);
    else if (insn.name === 'SoundPlay' && Number.isInteger(insn.args[0])) sounds.add(insn.args[0]);
    else if (insn.name === 'BgmPlay') bgms.add(insn.args[0]);
    else if (insn.name === 'NewScene') scenes.add(insn.args[0]);
    else if (insn.name === 'VideoPlay') videos.push(insn.args[0]);
    for (const arg of insn.args || []) {
      if (Array.isArray(arg) && arg.length > 0) {
        if (arg[0] && typeof arg[0] === 'object' && 'op' in arg[0] && 'offset' in arg[0]) {
          for (const sub of arg) scanInsnMeta(sub);
        } else {
          collectFlagsFromExpr(arg);
        }
      }
    }
  }

  for (const fn of header.functions) {
    const insns = disassembleRange(buf, fn.offset, fn.endOffset, {
      isEvo: header.isEvo,
      evoTable: header.evoTable,
    });
    functions.push({...fn, instructionCount: insns.length, instructions: insns});

    // Walk instructions to pair EvoVoiceLine (0xFD <mbinIdx>) with TextTalk / TextTalkNamed / TextMessage.
    let pendingMbinIndex = null;
    for (const insn of insns) {
      scanInsnMeta(insn);
      if (insn.name === 'EvoVoiceLine') {
        pendingMbinIndex = insn.args[0];
      } else if (insn.name === 'TextTalk' || insn.name === 'TextTalkNamed' || insn.name === 'TextMessage') {
        const charId = insn.name === 'TextMessage' ? 0xff : insn.args[0];
        const inlineSpeaker = insn.name === 'TextTalkNamed' ? insn.args[1] : null;
        const inlinePages =
          insn.name === 'TextMessage' ? insn.args[0] : insn.name === 'TextTalkNamed' ? insn.args[2] : insn.args[1];
        dialogueRefs.push({
          funcIndex: fn.index,
          offset: insn.offset,
          opcode: insn.name,
          charId,
          mbinIndex: pendingMbinIndex,
          inlineSpeaker,
          inlinePages,
        });
        pendingMbinIndex = null;
      } else if (insn.name === 'Menu') {
        menus.push({
          funcIndex: fn.index,
          offset: insn.offset,
          menuId: insn.args[0],
          ...insn.args[4],
        });
      } else if (insn.name === 'MenuAdd') {
        menus.push({
          funcIndex: fn.index,
          offset: insn.offset,
          menuId: insn.args[0],
          evoRef: insn.args[1].evoRef,
          options: [insn.args[1].text],
          text: insn.args[1].text,
        });
      }
    }
  }

  for (const m of header.monsters) {
    if (m.battleId) battles.add(m.battleId);
    if (m.flag) flagsChecked.add(m.flag);
  }
  const allFlags = new Set([...flagsSet, ...flagsUnset, ...flagsChecked]);

  return {
    ...header,
    functions,
    dialogueRefs,
    menus,
    referencedBgms: [...bgms].sort((a, b) => a - b),
    referencedScenes: [...scenes],
    referencedVideos: videos,
    referencedBattles: [...battles].sort((a, b) => a - b),
    referencedSounds: [...sounds].sort((a, b) => a - b),
    referencedFlags: {
      all: [...allFlags].sort((a, b) => a - b),
      set: [...flagsSet].sort((a, b) => a - b),
      unset: [...flagsUnset].sort((a, b) => a - b),
      checked: [...flagsChecked].sort((a, b) => a - b),
    },
  };
}

// Link a parsed scenario with its matching MBIN, t_name._dt character names, and data0.psarc talk/*.at9 map.
export function linkScenarioDialogue(scenario, mbin, {nameMap = null, talkByNum = null} = {}) {
  const mbinEntries = mbin?.entries || [];
  const linked = [];
  let matchedMbin = 0;
  let resolvedAudio = 0;
  let missingAudio = 0;

  for (const ref of scenario.dialogueRefs || []) {
    const entry = ref.mbinIndex !== null && ref.mbinIndex < mbinEntries.length ? mbinEntries[ref.mbinIndex] : null;
    if (entry) matchedMbin++;

    const charId = entry?.charId ?? ref.charId;
    const resolvedName =
      entry?.speakerText ||
      (nameMap && charId !== null && charId !== undefined ? nameMap.get(charId) ?? null : null);

    const audioFiles = [];
    for (const tag of entry?.audioVoiceIds || []) {
      const m = tag.match(/^#(\d+)V$/);
      if (!m) continue;
      const num = Number(m[1]);
      const file = talkByNum ? talkByNum.get(num) ?? null : null;
      if (file) resolvedAudio++;
      else missingAudio++;
      audioFiles.push({tag, voiceNumber: num, file});
    }

    linked.push({
      funcIndex: ref.funcIndex,
      offset: ref.offset,
      opcode: ref.opcode,
      mbinIndex: ref.mbinIndex,
      charId,
      speaker: resolvedName,
      text: entry ? entry.text : ref.inlinePages.join('\n'),
      portraitIds: entry?.portraitIds || [],
      lineIds: entry?.lineIds || [],
      audioFiles,
    });
  }

  return {
    mapName: scenario.mapName,
    location: scenario.location,
    totalDialogueRefs: linked.length,
    matchedMbin,
    resolvedAudio,
    missingAudio,
    menus: scenario.menus,
    dialogue: linked,
  };
}
