import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodePngHeader} from './png.mjs';
import {codeToGlyphIndex, glyphIndexToCode, parseFnt, renderFontSheetPng} from './fnt.mjs';
import {parseMbin, renderMbinPreviewPng} from './mbin.mjs';
import {itpToPng, parseItp} from './itp.mjs';
import {parseItc, renderItcFramesToPng} from './itc.mjs';
import {parseIt3, renderIt3TexturesToPng} from './it3.mjs';

const cli = fileURLToPath(new URL('parse-assets.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], {encoding: 'utf8'});

function makeTempDir(t) {
  fs.mkdirSync('build', {recursive: true});
  const dir = fs.mkdtempSync(join('build', 'assets-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}

function buildSyntheticFnt(glyphCount = 300) {
  const tableOffset = 0x104;
  const widths = Array.from({length: glyphCount}, (_, i) => (i === 0x20 ? 1 : (i % 12) + 4));
  const totalCols = widths.reduce((a, b) => a + b, 0);
  const bmpBytes = totalCols * 8;
  const buf = Buffer.alloc(tableOffset + (glyphCount + 1) * 4 + bmpBytes, 0);
  buf.write('VFNT', 0, 'ascii');
  buf.writeUInt32LE(32, 0x04);
  buf.writeUInt32LE(2, 0x08);
  buf.writeUInt32LE(bmpBytes, 0x0c);
  buf.writeUInt32LE(totalCols, 0x10);
  buf.writeUInt32LE(16, 0x14);
  buf.writeUInt32LE(glyphCount, 0x40);
  let off = 0;
  for (let i = 0; i < glyphCount; i++) {
    buf.writeUInt32LE((off & 0xffffff) | (widths[i] << 24), tableOffset + i * 4);
    // Draw a visible stroke inside each glyph bitmap
    const bmpOff = tableOffset + (glyphCount + 1) * 4 + off;
    buf.writeUInt32LE(0x003ffff0, bmpOff);
    buf.writeUInt32LE(0x0ffffc00, bmpOff + 4);
    off += widths[i] * 8;
  }
  buf.writeUInt32LE(bmpBytes, tableOffset + glyphCount * 4);
  return buf;
}

function buildSyntheticMbin() {
  // 3 entries: #0 empty ChrTalk, #1 ChrTalk with voice+portrait+2-byte glyph, #2 NpcTalk with speaker
  const e0 = Buffer.from([0x00]);
  const e1 = Buffer.concat([
    Buffer.from([0x00, 0xfe, 0x00]),
    Buffer.from('#179216J#1000F', 'ascii'),
    Buffer.from([0x81, 0x40, 0x01, 0x81, 0x41, 0x02, 0x00]),
  ]);
  const e2 = Buffer.concat([
    Buffer.from([0x00, 0x14, 0x00]),
    Buffer.from([0x81, 0x42, 0x00]), // speaker name
    Buffer.from([0x07, 0x02]), // color 2
    Buffer.from('OK', 'ascii'),
    Buffer.from([0x1f, 0x64, 0x00, 0x00]), // item #100
  ]);
  const pool = Buffer.concat([e0, e1, e2]);
  const hdr = Buffer.alloc(4 + 3 * 8);
  hdr.writeUInt32LE(3, 0);
  hdr.writeUInt32LE(1, 4);
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(1, 12);
  hdr.writeUInt32LE(e0.length, 16);
  hdr.writeUInt32LE(2, 20);
  hdr.writeUInt32LE(e0.length + e1.length, 24);
  return Buffer.concat([hdr, pool]);
}

function buildSyntheticItp1000(width = 8, height = 8) {
  const buf = Buffer.alloc(12 + 256 * 4 + width * height);
  buf.writeUInt32LE(1000, 0);
  buf.writeUInt32LE(width, 4);
  buf.writeUInt32LE(height, 8);
  for (let i = 0; i < 256; i++) {
    // RGBA in file: R=i, G=255-i, B=128, A=255
    buf[12 + i * 4] = i;
    buf[12 + i * 4 + 1] = 255 - i;
    buf[12 + i * 4 + 2] = 128;
    buf[12 + i * 4 + 3] = i === 0 ? 0 : 255;
  }
  for (let p = 0; p < width * height; p++) {
    buf[12 + 1024 + p] = p % 256;
  }
  return buf;
}

function buildSyntheticItpCcpiExternal() {
  // 4x4 CCPI v7 using external palette (flags = 0x0200, palSize = 0, cw = 2, ch = 2)
  // 4 chunks of 2x2: each chunk has n=1 tile [0,1,1,0], tile index 0 -> 1 + 4 + 1 = 6 bytes per chunk * 4 = 24 + 1 (empty cstr \0) = 25 bytes
  const inner = Buffer.alloc(25);
  inner[0] = 0; // empty external palette name '\0'
  let p = 1;
  for (let c = 0; c < 4; c++) {
    inner[p++] = 1; // 1 base 2x2 tile
    inner[p++] = 0;
    inner[p++] = 1;
    inner[p++] = 1;
    inner[p++] = 0;
    inner[p++] = 0; // emit tile 0
  }
  const hdr = Buffer.alloc(24);
  hdr.writeUInt32LE(1006, 0);
  hdr.writeUInt32LE(16 + inner.length, 4);
  hdr.write('CCPI', 8, 'ascii');
  hdr.writeUInt16LE(7, 12); // version 7
  hdr.writeUInt16LE(0, 14); // palSize 0
  hdr[16] = 1; // cw = 2
  hdr[17] = 1; // ch = 2
  hdr.writeUInt16LE(4, 18); // w = 4
  hdr.writeUInt16LE(4, 20); // h = 4
  hdr.writeUInt16LE(0x0200, 22); // external palette, uncompressed
  return Buffer.concat([hdr, inner]);
}

function buildSyntheticItcV102() {
  const itp0 = buildSyntheticItpCcpiExternal();
  const palCount = 2;
  const headerLen = 0x0d04 + 4 + palCount * 4;
  const buf = Buffer.alloc(headerLen + itp0.length, 0);
  buf.write('V102', 0, 'ascii');
  buf.writeUInt32LE(headerLen, 4); // frame 0 offset
  buf.writeUInt32LE(itp0.length, 8); // frame 0 length
  // scaleX[0] at 4 + 128*8 + 128*2 + 128*8 = 0x904, scaleY[0] at 0xb04
  buf.writeFloatLE(0.25, 0x504); // offsetX[0]
  buf.writeFloatLE(-0.5, 0x704); // offsetY[0]
  buf.writeFloatLE(1.0, 0x904);
  buf.writeFloatLE(1.0, 0xb04);
  buf.writeUInt32LE(palCount, 0x0d04);
  buf.writeUInt32LE(0x00000000, 0x0d08);
  buf.writeUInt32LE(0xff112233, 0x0d0c);
  itp0.copy(buf, headerLen);
  return buf;
}

function buildSyntheticIt3() {
  const chunk = (tag, payload) => {
    const h = Buffer.alloc(8);
    h.write(tag, 0, 'ascii');
    h.writeUInt32LE(payload.length, 4);
    return Buffer.concat([h, payload]);
  };
  const infoRoot = Buffer.alloc(140, 0);
  infoRoot.write('root', 0, 'ascii');
  infoRoot.writeFloatLE(1, 64);
  infoRoot.writeFloatLE(1, 84);
  infoRoot.writeFloatLE(1, 104);
  infoRoot.writeFloatLE(1, 124);
  infoRoot.writeFloatLE(3.84, 132);

  const chid = Buffer.alloc(132, 0);
  chid.write('root', 0, 'ascii');
  chid.writeUInt32LE(1, 64);
  chid.write('mesh_0', 68, 'ascii');

  const infoChild = Buffer.from(infoRoot);
  infoChild.fill(0, 0, 64);
  infoChild.write('mesh_0', 0, 'ascii');

  const bbox = Buffer.alloc(48, 0);
  bbox.writeFloatLE(-1, 0);
  bbox.writeFloatLE(-2, 4);
  bbox.writeFloatLE(-3, 8);
  bbox.writeFloatLE(1, 16);
  bbox.writeFloatLE(2, 20);
  bbox.writeFloatLE(3, 24);
  bbox.writeFloatLE(3.741657, 44);

  const itp = buildSyntheticItp1000(8, 8);
  const texi = Buffer.alloc(36 + itp.length, 0);
  texi.write('tex_demo', 0, 'ascii');
  itp.copy(texi, 36);

  return Buffer.concat([chunk('INFO', infoRoot), chunk('CHID', chid), chunk('INFO', infoChild), chunk('BBOX', bbox), chunk('TEXI', texi)]);
}

test('FNT roundtrip code mapping, glyph decoding, and atlas PNG output', () => {
  assert.equal(codeToGlyphIndex(0x41), 0x41);
  assert.equal(codeToGlyphIndex(0xc9, 0xce), 14222);
  assert.deepEqual(glyphIndexToCode(14222), {bytes: [0xc9, 0xce], hex: 'c9ce'});

  const fnt = parseFnt(buildSyntheticFnt(300));
  assert.equal(fnt.glyphCount, 300);
  const sheet = renderFontSheetPng(fnt, {start: 0, count: 32, columns: 8});
  const hdr = decodePngHeader(sheet.png);
  assert.equal(hdr.width, sheet.width);
  assert.equal(hdr.height, sheet.height);
});

test('MBIN dialogue tokenization and FNT visual PNG preview rendering', () => {
  const fnt = parseFnt(buildSyntheticFnt(350));
  const mbin = parseMbin(buildSyntheticMbin());
  assert.equal(mbin.count, 3);
  assert.equal(mbin.nonEmptyCount, 2);
  assert.deepEqual(mbin.entries[1].voiceIds, ['#179216J']);
  assert.deepEqual(mbin.entries[1].portraitIds, ['#1000F']);
  assert.equal(mbin.entries[1].lines.length, 2);
  assert.equal(mbin.entries[2].kindName, 'NpcTalk');
  assert.equal(mbin.entries[2].speakerGlyphs.length, 1);

  const preview = renderMbinPreviewPng(mbin, fnt);
  const hdr = decodePngHeader(preview.png);
  assert.ok(hdr.width > 50 && hdr.height > 64);
});

test('ITP 1000 & ITC V102 with external CCPI palette decode to valid PNGs', () => {
  const itp = parseItp(buildSyntheticItp1000(8, 8));
  assert.equal(itp.width, 8);
  assert.equal(itp.height, 8);
  const png8 = itpToPng(itp, {indexed: true});
  assert.equal(decodePngHeader(png8).colorType, 3);
  const png32 = itpToPng(itp, {indexed: false});
  assert.equal(decodePngHeader(png32).colorType, 6);

  const itc = parseItc(buildSyntheticItcV102(), {decodeFrames: true});
  assert.equal(itc.magic, 'V102');
  assert.equal(itc.activeFrames, 1);
  assert.equal(itc.sharedPaletteSize, 2);
  const frames = renderItcFramesToPng(itc);
  assert.equal(frames.length, 1);
  assert.deepEqual(decodePngHeader(frames[0].png), {width: 4, height: 4, bitDepth: 8, colorType: 3});
});

test('IT3 scene hierarchy, BBOX, and embedded TEXI PNG extraction', t => {
  const dir = makeTempDir(t);
  const it3Path = join(dir, 'sample.it3');
  fs.writeFileSync(it3Path, buildSyntheticIt3());

  const it3 = parseIt3(fs.readFileSync(it3Path), {decodeTextures: true});
  assert.equal(it3.nodeCount, 2);
  assert.equal(it3.nodes[1].parent, 'root');
  assert.deepEqual(it3.nodes[1].bbox.max, [1, 2, 3]);
  assert.equal(renderIt3TexturesToPng(it3).length, 1);

  const outDir = join(dir, 'it3_out');
  const res = run('--convert', it3Path, outDir);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.existsSync(join(outDir, 'scene.json')), true);
  assert.equal(fs.existsSync(join(outDir, 'textures', 'tex_demo.png')), true);
});
