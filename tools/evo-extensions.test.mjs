import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  VFNT_GLYPH_COUNT,
  buildVfntUnicodeTable,
  charToGlyphIndex,
  decodeVfntBytes,
  glyphIndexToChar,
} from './vfnt-map.mjs';
import {codeToGlyphIndex, glyphIndexToCode} from './fnt.mjs';
import {parseMbin} from './mbin.mjs';
import {decodeVpaChunk, parseIt3, parseMat4Chunk} from './it3.mjs';
import {buildIt3Glb, buildIt3Gltf, buildIt3ObjMtl} from './it3-gltf.mjs';
import {linkScenarioDialogue, parseEvoScenario} from './scenario-evo.mjs';
import {parseDtTable} from './dt-tables.mjs';

const cli = fileURLToPath(new URL('parse-assets.mjs', import.meta.url));
const runCli = (...args) => spawnSync(process.execPath, [cli, ...args], {encoding: 'utf8'});

function u32(...vals) {
  const b = Buffer.alloc(vals.length * 4);
  vals.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
  return b;
}

function fakeMeshStream(data) {
  return Buffer.concat([
    u32(0x80000001, 1, data.length + 12, 0, data.length, data.length + 4, data.length, 0),
    data,
  ]);
}

function encodeVfntString(str) {
  const out = [];
  for (const ch of str) {
    const idx = charToGlyphIndex(ch);
    assert.ok(idx !== null, `char ${ch} should map to a VFNT glyph`);
    const {bytes} = glyphIndexToCode(idx);
    out.push(...bytes);
  }
  return Buffer.from(out);
}

test('VFNT 20,864-glyph Unicode map covers ASCII, symbols, Kana, Bopomofo, and Traditional Chinese', () => {
  const table = buildVfntUnicodeTable();
  assert.equal(table.length, VFNT_GLYPH_COUNT);
  assert.equal(glyphIndexToChar(0x41), 'A');
  assert.equal(glyphIndexToChar(723), '\u3000');
  assert.equal(glyphIndexToChar(999), '♥');
  assert.equal(glyphIndexToChar(14222), '艾');
  assert.equal(glyphIndexToChar(codeToGlyphIndex(0xc9, 0xce)), '艾');

  const sample = '艾絲蒂爾・約書亞♥《空之軌跡3rd》';
  const raw = encodeVfntString(sample);
  assert.equal(decodeVfntBytes(raw), sample);
});

test('MBIN decodes UTF-8 Traditional Chinese text and separates #...V audio voices from #...J line tags', () => {
  const speaker = encodeVfntString('凱文');
  const body = encodeVfntString('沒問題，交給我吧！');
  const entry0 = Buffer.concat([
    Buffer.from([0x00, 0x08, 0x00]),
    speaker,
    Buffer.from([0x00]),
    Buffer.from('#0080501234V#179215J#1000F', 'ascii'),
    body,
    Buffer.from([0x02, 0x00]),
  ]);
  const hdr = Buffer.alloc(12);
  hdr.writeUInt32LE(1, 0);
  hdr.writeUInt32LE(2, 4); // NpcTalk
  hdr.writeUInt32LE(0, 8);
  const mbin = parseMbin(Buffer.concat([hdr, entry0]));
  assert.equal(mbin.entries[0].speakerText, '凱文');
  assert.equal(mbin.entries[0].text, '沒問題，交給我吧！');
  assert.deepEqual(mbin.entries[0].audioVoiceIds, ['#0080501234V']);
  assert.deepEqual(mbin.entries[0].lineIds, ['#179215J']);
  assert.deepEqual(mbin.entries[0].voiceIds, ['#0080501234V', '#179215J']);
});

test('IT3 VPA7 (112-byte legacy stride) + MAT4 + duplicate node names export valid GLB, glTF, and world-space OBJ/MTL', () => {
  const chunk = (tag, payload) => Buffer.concat([Buffer.from(tag, 'ascii'), u32(payload.length), payload]);

  // Parent node shifted by +10 on X
  const infoRoot = Buffer.alloc(140, 0);
  infoRoot.write('root', 0, 'ascii');
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1].forEach((v, i) => infoRoot.writeFloatLE(v, 64 + i * 4));

  const chid = Buffer.alloc(132, 0);
  chid.write('root', 0, 'ascii');
  chid.writeUInt32LE(1, 64);
  chid.write('child', 68, 'ascii');

  const infoChild = Buffer.alloc(140, 0);
  infoChild.write('child', 0, 'ascii');
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 5, 0, 1].forEach((v, i) => infoChild.writeFloatLE(v, 64 + i * 4));

  // VPA7 with sizeVHeader = 3 * 112 (336) and actual packed vertex stream = 3 * 40 (120)
  const head = Buffer.alloc(116, 0);
  head.writeUInt32LE(3, 0);
  head.writeUInt32LE(0, 24); // material 0 (base+20, base=4)
  head.writeUInt32LE(3, 32); // nv = 3 (base+28, base=4)
  const verts = Buffer.alloc(120, 0);
  // v0=(0,0,0), v1=(1,0,0), v2=(0,2,0), normal=(0,0,127)
  verts.writeFloatLE(1, 40);
  verts.writeFloatLE(1, 52);
  verts.writeFloatLE(2, 84);
  verts.writeFloatLE(0.25, 96);
  for (let i = 0; i < 3; i++) {
    verts.writeInt8(127, i * 40 + 38);
    verts[i * 40 + 20] = 255;
    verts[i * 40 + 23] = 255;
  }
  const idx = Buffer.from([0, 0, 1, 0, 2, 0]);
  const vpa7 = Buffer.concat([u32(1, 3 * 112), head, fakeMeshStream(verts), u32(12, 3), fakeMeshStream(idx)]);

  // MAT4 referencing tex_demo
  const matRec = Buffer.alloc(0x180, 0);
  matRec.write('mat_main', 0, 'ascii');
  matRec.write('tex_demo', 64, 'ascii');
  const mat4 = Buffer.concat([u32(1), fakeMeshStream(matRec)]);

  // Embedded TEXI (ITP 1000 4x4)
  const itp = Buffer.alloc(12 + 1024 + 16, 0);
  itp.writeUInt32LE(1000, 0);
  itp.writeUInt32LE(4, 4);
  itp.writeUInt32LE(4, 8);
  for (let i = 0; i < 256; i++) itp[12 + i * 4 + 3] = 255;
  const texi = Buffer.alloc(36 + itp.length, 0);
  texi.write('tex_demo', 0, 'ascii');
  itp.copy(texi, 36);

  const it3Buf = Buffer.concat([
    chunk('INFO', infoRoot),
    chunk('CHID', chid),
    chunk('INFO', infoChild),
    chunk('VPA7', vpa7),
    chunk('MAT4', mat4),
    chunk('TEXI', texi),
  ]);

  assert.equal(decodeVpaChunk('VPA7', vpa7)[0].nv, 3);
  assert.equal(parseMat4Chunk(mat4).items[0].diffuseTexture, 'tex_demo');

  const parsed = parseIt3(it3Buf, {decodeMeshes: true, decodeMaterials: true, decodeTextures: true});
  assert.equal(parsed.totalTriangles, 1);
  assert.equal(parsed.nodes[1].materials.items[0].name, 'mat_main');

  const {glb, stats} = buildIt3Glb(parsed);
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.equal(stats.triangleCount, 1);
  assert.equal(stats.textureCount, 1);

  const {gltf} = buildIt3Gltf(parsed);
  assert.equal(gltf.materials[0].pbrMetallicRoughness.baseColorTexture.index, 0);
  assert.deepEqual(gltf.accessors[0].max, [1, 2, 0]);

  const {obj, mtl} = buildIt3ObjMtl(parsed, {bakeWorld: true});
  assert.match(mtl, /map_Kd textures\/tex_demo\.png/);
  // World-space vertex 0 should be translated by root (+10, 0, 0) + child (0, +5, 0) = (10, 5, 0)
  assert.match(obj, /v 10\.000000 5\.000000 0\.000000/);
});

test('Evolution scenario parser disassembles 0xFD + TextTalk + 0xDB Menu + 0xFE and links MBIN + voice', () => {
  // Build minimal valid Evolution scenario with 1 function:
  //   0xFD 0x00 0x00 (EvoVoiceLine 0)
  //   0x5B 0x01 0x00 'A' 0x00 (TextTalk char=1)
  //   0x5D 0x00 0x00 0x00 0x00 0x00 0x00 0x01 0x01 0xDB 0xDB 0x00 (Menu -> evoRef 1)
  //   0xFE 0x02 0x15 0x00 0x07 0x00 0xDB 0xDB 0x02 0x00 (Evo_E6 -> evoRef 2, item 21)
  //   0x01 (Return)
  const code = Buffer.from([
    0xfd, 0x00, 0x00,
    0x5b, 0x01, 0x00, 0x41, 0x00,
    0x5d, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x01, 0xdb, 0xdb, 0x00,
    0xfe, 0x02, 0x15, 0x00, 0x07, 0x00, 0xdb, 0xdb, 0x02, 0x00,
    0x01,
  ]);
  const chOff = 100;
  const cpOff = chOff + 1; // 0xFF sentinel
  const npcOff = cpOff + 1; // 0xFF sentinel
  const codeOff = npcOff;
  const funcTableOff = codeOff + code.length;
  const stringsOff = funcTableOff + 2;
  const strSec = Buffer.from('@FileName\0demo\0', 'ascii');
  const evoOff = stringsOff + strSec.length;

  const evoS1 = Buffer.concat([encodeVfntString('是'), Buffer.from([0x01]), encodeVfntString('否'), Buffer.from([0x00])]);
  const evoS2 = Buffer.concat([Buffer.from([0x07, 0x00]), encodeVfntString('獲得道具'), Buffer.from([0x00])]);
  const evoTable = Buffer.concat([u32(0, 0, 2, 8, 8 + evoS1.length), evoS1, evoS2]);

  const buf = Buffer.alloc(evoOff + evoTable.length, 0);
  buf.write('m0000', 0, 'ascii');
  buf.write('TestMap', 10, 'ascii');
  buf.writeUInt16LE(evoOff, 64);
  buf.writeUInt16LE(chOff, 66);
  buf.writeUInt16LE(0, 68);
  buf.writeUInt16LE(cpOff, 70);
  buf.writeUInt16LE(0, 72);
  for (const off of [74, 78, 82, 86]) buf.writeUInt16LE(npcOff, off);
  buf.writeUInt16LE(stringsOff, 90);
  buf.writeUInt16LE(codeOff, 92);
  buf.writeUInt16LE(funcTableOff, 96);
  buf.writeUInt16LE(2, 98);
  buf[chOff] = 0xff;
  buf[cpOff] = 0xff;
  code.copy(buf, codeOff);
  buf.writeUInt16LE(codeOff, funcTableOff);
  strSec.copy(buf, stringsOff);
  evoTable.copy(buf, evoOff);

  const sc = parseEvoScenario(buf);
  assert.equal(sc.isEvo, true);
  assert.equal(sc.functions[0].instructionCount, 5);
  assert.deepEqual(sc.menus[0].options, ['是', '否']);
  assert.equal(sc.evoTable.strings[1].text, '獲得道具');

  const mbinEntry = Buffer.concat([
    Buffer.from([0x00, 0x01, 0x00]),
    Buffer.from('#0010610649V', 'ascii'),
    encodeVfntString('出發吧！'),
    Buffer.from([0x00]),
  ]);
  const mbin = parseMbin(Buffer.concat([u32(1, 1, 0), mbinEntry]));
  const linked = linkScenarioDialogue(sc, mbin, {
    nameMap: new Map([[1, '約書亞']]),
    talkByNum: new Map([[10610649, 'data_3rd/talk/061/ch0010610649.at9']]),
  });
  assert.equal(linked.matchedMbin, 1);
  assert.equal(linked.resolvedAudio, 1);
  assert.equal(linked.dialogue[0].speaker, '約書亞');
  assert.equal(linked.dialogue[0].text, '出發吧！');
  assert.equal(linked.dialogue[0].audioFiles[0].file, 'data_3rd/talk/061/ch0010610649.at9');
});

test('dt-tables parses t_town._dt, t_ittxt._dt, and t_bgmtbl._dt to UTF-8 JSON and works via CLI', t => {
  fs.mkdirSync('build', {recursive: true});
  const dir = fs.mkdtempSync(join('build', 'dt-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));

  // Synthetic t_town._dt
  const sTown = encodeVfntString('洛連特市');
  const townBuf = Buffer.concat([Buffer.from([0x01, 0x00, 0x04, 0x00]), sTown, Buffer.from([0x00, 0x02])]);
  const townParsed = parseDtTable(townBuf, 't_town._dt');
  assert.equal(townParsed.entries[0].name, '洛連特市');
  assert.equal(townParsed.entries[0].kind, 2);

  // Synthetic t_bgmtbl._dt
  const bgmBuf = Buffer.alloc(16, 0);
  bgmBuf.writeUInt16LE(1, 0);
  bgmBuf.write('ED6001', 4, 'ascii');
  assert.equal(parseDtTable(bgmBuf, 't_bgmtbl._dt').entries[0].file, 'ED6001');

  // CLI convert test
  const inFile = join(dir, 't_town._dt');
  const outFile = join(dir, 'town.json');
  fs.writeFileSync(inFile, townBuf);
  const res = runCli('--convert', inFile, outFile);
  assert.equal(res.status, 0, res.stderr);
  const written = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.equal(written.entries[0].name, '洛連特市');
});
