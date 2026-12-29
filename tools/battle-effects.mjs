import {decodeVfntBytes} from './vfnt-map.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function round4(n) {
  return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
}

const sjisDecoder = new TextDecoder('shift_jis', {fatal: false});

function readNullStr(buf, start, maxLen, encoding = 'ascii') {
  const end = Math.min(buf.length, start + maxLen);
  let nul = buf.indexOf(0, start);
  if (nul < 0 || nul > end) nul = end;
  const raw = buf.subarray(start, nul);
  if (encoding === 'sjis') return sjisDecoder.decode(raw);
  if (encoding === 'vfnt') return decodeVfntBytes(raw);
  return raw.toString('ascii');
}

// Parse u16-offset-table based Falcom _dt file into record slices.
function readU16OffsetTable(buf) {
  check(buf.length >= 2, 'DT 表过短');
  const firstOff = buf.readUInt16LE(0);
  check(firstOff >= 2 && firstOff <= buf.length && firstOff % 2 === 0, `DT 偏移表头异常: ${firstOff}`);
  const count = firstOff / 2;
  const offsets = [];
  for (let i = 0; i < count; i++) offsets.push(buf.readUInt16LE(i * 2));
  const records = [];
  for (let i = 0; i < count; i++) {
    const start = offsets[i];
    const next = i + 1 < count ? offsets[i + 1] : buf.length;
    if (start <= buf.length && next >= start && next <= buf.length) {
      records.push({index: i, offset: start, data: buf.subarray(start, next)});
    }
  }
  return {count, offsets, records};
}

// Parse t_mons._dt (271 x 8B: msFileId u32 + group u16 + flags u16).
export function parseTMons(buf) {
  check(buf.length % 8 === 0, `t_mons._dt 长度非 8 字节倍数: ${buf.length}`);
  const items = [];
  for (let o = 0; o < buf.length; o += 8) {
    const msFileId = buf.readUInt32LE(o);
    items.push({
      index: o / 8,
      msFileId,
      msFileIdHex: `0x${msFileId.toString(16).padStart(6, '0')}`,
      group: buf.readUInt16LE(o + 4),
      flags: buf.readUInt16LE(o + 6),
    });
  }
  return {format: 'falcom-ed6-t_mons', count: items.length, items};
}

// Parse t_msas._dt (296 x 8B: msFileId u32 -> asFileId u32).
export function parseTMsas(buf) {
  check(buf.length % 8 === 0, `t_msas._dt 长度非 8 字节倍数: ${buf.length}`);
  const items = [];
  for (let o = 0; o < buf.length; o += 8) {
    const msFileId = buf.readUInt32LE(o);
    const asFileId = buf.readUInt32LE(o + 4);
    items.push({
      index: o / 8,
      msFileId,
      msFileIdHex: `0x${msFileId.toString(16).padStart(6, '0')}`,
      asFileId,
      asFileIdHex: `0x${asFileId.toString(16).padStart(6, '0')}`,
    });
  }
  return {format: 'falcom-ed6-t_msas', count: items.length, items};
}

// Parse monsnote.dt1 (Shift-JIS CSV mapping decimal FileId -> MS code & JP name).
export function parseMonsNoteCsv(buf) {
  const text = sjisDecoder.decode(buf);
  const items = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    const parts = line.split(',');
    if (parts.length < 2) continue;
    const fileId = Number(parts[0].trim());
    if (!Number.isInteger(fileId) || fileId <= 0) continue;
    items.push({
      fileId,
      fileIdHex: `0x${fileId.toString(16).padStart(6, '0')}`,
      msCode: (parts[1] || '').trim(),
      jpName: (parts[2] || '').trim() || null,
      extra: parts.slice(3).map(s => s.trim()).filter(Boolean),
    });
  }
  return {format: 'falcom-ed6-monsnote-csv', count: items.length, items};
}

// Parse a battle/dat/dt30xxxx._dt file — automatically distinguishing ms* (enemy) vs as* (battle animation script).
export function parseBattleDat(buf, fileId = null) {
  check(buf.length >= 16, 'battle/dat 文件过短');
  const firstU32 = buf.readUInt32LE(0);
  // Enemy ms* files always begin with an asFileId in 0x0030xxxx (or 0x00000000 in special templates) and have length >= 256.
  const isMs =
    (firstU32 >= 0x00300000 && firstU32 <= 0x0030ffff) ||
    (buf.length >= 300 && buf.readUInt16LE(0) > buf.length);

  if (isMs) {
    return parseMsEnemy(buf, fileId);
  }
  return parseAsScript(buf, fileId);
}

// Parse ms* enemy stat, resistance, sepith, AI/skill, and VFNT name/description record.
export function parseMsEnemy(buf, fileId = null) {
  check(buf.length >= 0x60, 'MS 敌人数据过短');
  const asFileId = buf.readUInt32LE(0);
  const stats = {
    level: buf.readUInt16LE(0x04),
    maxHp: buf.readUInt32LE(0x06),
    hp: buf.readUInt32LE(0x0a),
    maxEp: buf.readUInt16LE(0x0e),
    ep: buf.readUInt16LE(0x10),
    maxCp: buf.readUInt16LE(0x12),
    cp: buf.readUInt16LE(0x14),
    spd: buf.readUInt16LE(0x16),
    mov: buf.readUInt16LE(0x18),
    rng: buf.readUInt16LE(0x1a),
    str: buf.readUInt16LE(0x1c),
    def: buf.readUInt16LE(0x1e),
    ats: buf.readUInt16LE(0x20),
    adf: buf.readUInt16LE(0x22),
    dex: buf.readUInt16LE(0x24),
    agl: buf.readUInt16LE(0x26),
    exp: buf.readUInt16LE(0x2a),
  };
  const statusResistFlags = buf.readUInt32LE(0x34);
  const sepith = {
    earth: buf[0x48],
    water: buf[0x49],
    fire: buf[0x4a],
    wind: buf[0x4b],
    time: buf[0x4c],
    space: buf[0x4d],
    mirage: buf[0x4e],
  };

  // Extract trailing NUL-terminated VFNT strings (enemy name & monster notebook description).
  let end = buf.length;
  while (end > 0 && buf[end - 1] === 0) end--;
  const trailingStrings = [];
  let cur = end;
  for (let k = 0; k < 2 && cur > 0x80; k++) {
    let start = cur - 1;
    while (start > 0x80 && buf[start - 1] !== 0) start--;
    const slice = buf.subarray(start, cur);
    if (slice.length > 0) {
      const decoded = decodeVfntBytes(slice).replace(/\\n/g, '\n');
      trailingStrings.unshift(decoded);
    }
    cur = start - 1;
    while (cur > 0x80 && buf[cur - 1] === 0) cur--;
  }
  const description = trailingStrings.length >= 2 ? trailingStrings[1] : null;
  const name = trailingStrings.length >= 1 ? trailingStrings[0] : null;

  // Scan for embedded VFNT custom craft/skill names between 0xC0 and cur.
  const skillStrings = [];
  if (cur > 0xc0) {
    let p = 0xc0;
    while (p < cur) {
      // Look for contiguous printable VFNT runs >= 4 bytes terminated by 0x00.
      if (buf[p] >= 0x81 && buf[p] <= 0xec) {
        let q = p;
        let valid = true;
        while (q < cur && buf[q] !== 0) {
          if (buf[q] >= 0x80 && buf[q] <= 0xec && q + 1 < cur && buf[q + 1] >= 0x40) {
            q += 2;
          } else if (buf[q] >= 0x20 && buf[q] <= 0x7e) {
            q += 1;
          } else {
            valid = false;
            break;
          }
        }
        if (valid && q < cur && buf[q] === 0 && q - p >= 4 && q - p <= 120) {
          const s = decodeVfntBytes(buf.subarray(p, q)).replace(/\\n/g, '\n');
          if (!s.includes('\u27E6') && /[\u4e00-\u9fff\u3040-\u30ff]/.test(s)) {
            skillStrings.push({offset: p, text: s});
          }
          p = q + 1;
          continue;
        }
      }
      p++;
    }
  }

  return {
    format: 'falcom-ed6-ms-enemy',
    kind: 'ms',
    fileId,
    fileIdHex: fileId !== null ? `0x${fileId.toString(16).padStart(6, '0')}` : null,
    asFileId,
    asFileIdHex: `0x${asFileId.toString(16).padStart(6, '0')}`,
    byteLength: buf.length,
    name,
    description,
    stats,
    statusResistFlags,
    sepith,
    skillStrings,
  };
}

// Parse as* battle animation script (chip FileId table + action entry pointer table + bytecode range).
export function parseAsScript(buf, fileId = null) {
  check(buf.length >= 10, 'AS 战斗动画脚本过短');
  const actionTableStart = buf.readUInt16LE(0);
  const actionTableEnd = buf.readUInt16LE(2);
  const flags = buf.readUInt16LE(4);

  // Read u32 chip FileIds from offset 6 until 0xFFFFFFFF sentinel or actionTableStart.
  const chips = [];
  let p = 6;
  const chipLimit = Math.min(buf.length - 4, actionTableStart > 6 ? actionTableStart : buf.length);
  while (p + 4 <= chipLimit) {
    const id = buf.readUInt32LE(p);
    p += 4;
    if (id === 0xffffffff) break;
    chips.push({fileId: id, fileIdHex: `0x${id.toString(16).padStart(6, '0')}`});
  }

  // Standard ED6 battle action slots in action pointer table.
  const ACTION_SLOT_NAMES = [
    'init', 'stand', 'move', 'underAttack', 'dead', 'normalAttack', 'magicCast', 'magicRelease',
    'craft0', 'craft1', 'craft2', 'craft3', 'craft4', 'craft5', 'craft6', 'craft7',
    'win', 'itemUse', 'retreat', 'counter', 'sBreak',
  ];
  const actions = [];
  if (actionTableStart >= 6 && actionTableEnd >= actionTableStart && actionTableEnd <= buf.length) {
    const count = Math.floor((actionTableEnd - actionTableStart) / 2);
    for (let i = 0; i < count; i++) {
      const off = buf.readUInt16LE(actionTableStart + i * 2);
      actions.push({
        slot: i,
        name: ACTION_SLOT_NAMES[i] || `action_${i}`,
        offset: off,
        valid: off >= actionTableEnd && off < buf.length,
      });
    }
  }

  return {
    format: 'falcom-ed6-as-battle-script',
    kind: 'as',
    fileId,
    fileIdHex: fileId !== null ? `0x${fileId.toString(16).padStart(6, '0')}` : null,
    byteLength: buf.length,
    flags,
    actionTableStart,
    actionTableEnd,
    chipCount: chips.length,
    chips,
    actionCount: actions.length,
    actions,
    bytecodeBytes: Math.max(0, buf.length - actionTableEnd),
  };
}

// Parse t_btset1._dt / t_btset2._dt battle encounter & formation database.
export function parseTBtset(buf) {
  check(buf.length >= 16, 't_btset 过短');
  const encounterTableOff = buf.readUInt16LE(0);
  check(encounterTableOff >= 4 && encounterTableOff < buf.length, `t_btset 偏移表异常: ${encounterTableOff}`);

  // Extract battle encounter pointer table starting at encounterTableOff.
  const firstEncOff = buf.readUInt16LE(encounterTableOff);
  const encPtrCount = firstEncOff > encounterTableOff && firstEncOff <= buf.length
    ? Math.floor((firstEncOff - encounterTableOff) / 2)
    : 0;

  const encounters = [];
  for (let i = 0; i < encPtrCount; i++) {
    const off = buf.readUInt16LE(encounterTableOff + i * 2);
    const nextOff = i + 1 < encPtrCount ? buf.readUInt16LE(encounterTableOff + (i + 1) * 2) : buf.length;
    if (off >= buf.length || nextOff < off) continue;
    const recLen = Math.min(nextOff, buf.length) - off;
    // Scan for referenced enemy msFileIds (0x0030xxxx) within this encounter slice.
    const enemies = [];
    for (let k = 0; k + 4 <= recLen; k += 2) {
      const v = buf.readUInt32LE(off + k);
      if (v >= 0x00300080 && v <= 0x00300fff) {
        enemies.push({offsetInRecord: k, msFileId: v, msFileIdHex: `0x${v.toString(16).padStart(6, '0')}`});
        k += 2;
      }
    }
    encounters.push({
      battleId: i,
      offset: off,
      byteLength: recLen,
      flags: recLen >= 2 ? buf.readUInt16LE(off) : 0,
      mapIndex: recLen >= 4 ? buf.readUInt16LE(off + 2) : 0,
      bgmId: recLen >= 10 ? buf.readUInt16LE(off + 8) : 0,
      enemyRefs: enemies,
    });
  }

  // Also scan enemy-group pool between encounterTableOff + encPtrCount*2 and firstEncOff if any.
  const allMsRefs = new Set();
  for (let o = 0; o + 4 <= buf.length; o += 2) {
    const v = buf.readUInt32LE(o);
    if (v >= 0x00300080 && v <= 0x00300fff) allMsRefs.add(v);
  }

  return {
    format: 'falcom-ed6-t_btset',
    byteLength: buf.length,
    encounterTableOff,
    firstEncounterOff: firstEncOff,
    encounterCount: encounters.length,
    uniqueEnemyMsCount: allMsRefs.size,
    uniqueEnemyMsIds: [...allMsRefs].sort((a, b) => a - b).map(v => `0x${v.toString(16).padStart(6, '0')}`),
    encounters,
  };
}

// Parse t_magqrt._dt (151 arts x 16B: magicId u16 + 7x u16 element requirements).
export function parseTMagqrt(buf) {
  const {records} = readU16OffsetTable(buf);
  const items = [];
  for (const r of records) {
    if (r.data.length < 16) continue;
    items.push({
      index: r.index,
      magicId: r.data.readUInt16LE(0),
      requirements: {
        earth: r.data.readUInt16LE(2),
        water: r.data.readUInt16LE(4),
        fire: r.data.readUInt16LE(6),
        wind: r.data.readUInt16LE(8),
        time: r.data.readUInt16LE(10),
        space: r.data.readUInt16LE(12),
        mirage: r.data.readUInt16LE(14),
      },
    });
  }
  return {format: 'falcom-ed6-t_magqrt', count: items.length, items};
}

// Parse t_status._dt (19 party members, 148 levels x 22B growth table).
export function parseTStatus(buf) {
  const {records} = readU16OffsetTable(buf);
  const characters = [];
  for (const r of records) {
    const levelStride = 22;
    const levelCount = Math.floor(r.data.length / levelStride);
    const sampleLevels = [];
    for (const lv of [1, 50, 100, Math.min(148, levelCount)]) {
      if (lv <= 0 || lv > levelCount) continue;
      const o = (lv - 1) * levelStride;
      sampleLevels.push({
        level: r.data.readUInt16LE(o),
        hp: r.data.readUInt16LE(o + 2),
        ep: r.data.readUInt16LE(o + 4),
        str: r.data.readUInt16LE(o + 6),
        def: r.data.readUInt16LE(o + 8),
        ats: r.data.readUInt16LE(o + 10),
        adf: r.data.readUInt16LE(o + 12),
        dex: r.data.readUInt16LE(o + 14),
        agl: r.data.readUInt16LE(o + 16),
        spd: r.data.readUInt16LE(o + 18),
        unk20: r.data.readUInt16LE(o + 20),
      });
    }
    characters.push({
      charIndex: r.index,
      levelCount,
      byteLength: r.data.length,
      sampleLevels,
    });
  }
  return {format: 'falcom-ed6-t_status', count: characters.length, characters};
}

// Parse t_shop._dt (shop item inventories).
export function parseTShop(buf) {
  const {records} = readU16OffsetTable(buf);
  const shops = records.map(r => {
    const items = [];
    for (let o = 0; o + 2 <= r.data.length; o += 2) {
      const id = r.data.readUInt16LE(o);
      if (id === 0xffff || id === 0) continue;
      items.push(id);
    }
    return {shopId: r.index, itemCount: items.length, itemIds: items};
  });
  return {format: 'falcom-ed6-t_shop', count: shops.length, shops};
}

// Parse t_crfget._dt (craft learning levels per party character).
export function parseTCrfget(buf) {
  const {records} = readU16OffsetTable(buf);
  const characters = records.map(r => {
    const learns = [];
    for (let o = 0; o + 4 <= r.data.length; o += 4) {
      const craftId = r.data.readUInt16LE(o);
      const level = r.data.readUInt16LE(o + 2);
      if (craftId === 0xffff && level === 0xffff) break;
      if (craftId !== 0 || level !== 0) learns.push({craftId, level});
    }
    return {charIndex: r.index, learnCount: learns.length, learns};
  });
  return {format: 'falcom-ed6-t_crfget', count: characters.length, characters};
}

// Parse t_orb._dt (character orbment slot & line definitions).
export function parseTOrb(buf) {
  const {records} = readU16OffsetTable(buf);
  const characters = records.map(r => ({
    charIndex: r.index,
    byteLength: r.data.length,
    slotCount: r.data.length > 0 ? r.data[0] : 0,
    rawBytes: [...r.data],
  }));
  return {format: 'falcom-ed6-t_orb', count: characters.length, characters};
}

// Parse t_bmap._dt (battle arena map definitions).
export function parseTBmap(buf) {
  const count = buf.length >= 2 ? buf.readUInt16LE(0) : 0;
  return {
    format: 'falcom-ed6-t_bmap',
    declaredCount: count,
    byteLength: buf.length,
  };
}

// Parse effect/eff/*.eff (EF20 battle & field particle/effect definition).
export function parseEff(buf) {
  check(buf.length >= 28, 'EFF 文件过短');
  const magic = buf.subarray(0, 4).toString('ascii');
  check(magic === 'EF20' || magic.startsWith('EF'), `EFF 魔数异常: ${magic}`);
  const name = readNullStr(buf, 4, 16, 'sjis');
  const flags = buf.readUInt32LE(20);
  const version = buf.readUInt16LE(24);
  const emitterCount = buf.readUInt16LE(26);

  // Extract all referenced .itp / .it3 asset filenames inside the EFF payload.
  const textures = new Set();
  const models = new Set();
  const asciiMatches = buf.toString('latin1').match(/[A-Za-z0-9_.-]+\.(?:itp|it3|png|dds)/gi) || [];
  for (const m of asciiMatches) {
    if (m.toLowerCase().endsWith('.it3')) models.add(m);
    else textures.add(m);
  }

  return {
    format: 'falcom-ed6-eff-effect',
    magic,
    name,
    flags,
    version,
    emitterCount,
    byteLength: buf.length,
    textures: [...textures],
    models: [...models],
  };
}

// Parse effect/eps/*.eps (map-placed effect instances: u32 count + count * 76B).
export function parseEps(buf) {
  check(buf.length >= 4, 'EPS 文件过短');
  const count = buf.readUInt32LE(0);
  const instances = [];
  for (let i = 0; i < count && 4 + (i + 1) * 76 <= buf.length; i++) {
    const o = 4 + i * 76;
    const effName = readNullStr(buf, o + 8, 16, 'ascii');
    const f = k => round4(buf.readFloatLE(o + k));
    instances.push({
      index: i,
      id0: buf.readUInt32LE(o),
      id1: buf.readUInt32LE(o + 4),
      effName,
      pos: [f(24), f(28), f(32)],
      rotation: [f(36), f(40), f(44)],
      scale: [f(48), f(52), f(56)],
      extra: [f(60), f(64), f(68), f(72)],
    });
  }
  return {
    format: 'falcom-ed6-eps-placed-effects',
    count: instances.length,
    declaredCount: count,
    byteLength: buf.length,
    instances,
  };
}

// Parse attack/fachr*._bn field attack animation script.
export function parseFieldAttackBn(buf) {
  check(buf.length >= 8, 'field attack _bn 文件过短');
  const u16s = [];
  for (let o = 0; o + 2 <= Math.min(16, buf.length); o += 2) u16s.push(buf.readUInt16LE(o));
  return {
    format: 'falcom-ed6-field-attack-bn',
    byteLength: buf.length,
    headerU16: u16s,
  };
}

// Build structured character sprite animation metadata from a parsed ITC container.
// Trails in the Sky field sprites follow standard 8-direction slot conventions:
//   - Standard 8-dir walk/stand sheets (ch*.itc): 8 directions (N, NE, E, SE, S, SW, W, NW) or 4 mirrored pairs,
//     with per-frame anchor offsets (offsetX, offsetY) and world scale (scaleX, scaleY) stored in ITC frames.
export function buildCharacterSpriteMetadata(itc, {defaultFps = 10} = {}) {
  const frames = (itc.frames || []).map((f, idx) => ({
    index: idx,
    imageIndex: f.imageIndex ?? idx,
    width: f.width ?? null,
    height: f.height ?? null,
    anchorOffset: [f.offsetX ?? 0, f.offsetY ?? 0],
    scale: [f.scaleX ?? 1, f.scaleY ?? 1],
    durationMs: Math.round(1000 / defaultFps),
  }));
  const dirNames = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'];
  const directions = frames.length >= 8 && frames.length % 8 === 0
    ? dirNames.map((dir, d) => {
        const perDir = frames.length / 8;
        return {
          direction: dir,
          angleDeg: d * 45,
          frameIndices: Array.from({length: perDir}, (_, k) => d * perDir + k),
        };
      })
    : null;
  return {
    format: 'falcom-ed6-character-sprite-animation',
    itcVersion: itc.version ?? null,
    frameCount: frames.length,
    defaultFps,
    directions,
    frames,
  };
}
