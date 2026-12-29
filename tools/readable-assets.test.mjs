import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {auditVfntMap, glyphIndexToChar} from './vfnt-map.mjs';
import {parseKan4Chunk, parseKan6Chunk} from './it3.mjs';
import {extractMapCollision, sampleGroundHeight, buildCollisionGlb, parseEn2, parseOp2, parseBmh} from './map-data.mjs';
import {parseTMons, parseTMsas, parseAsScript, parseEff, parseEps} from './battle-effects.mjs';
import {parseAt9Header, parseVagHeader} from './media-ui.mjs';

test('VFNT audit verifies 20,864 glyphs, g718 fix, and only 3 intentional Evo duplicates', () => {
  const audit = auditVfntMap();
  assert.equal(audit.glyphCount, 20864);
  assert.equal(audit.uniqueCodePoints, 20861);
  assert.equal(audit.duplicateCount, 3);
  assert.ok(audit.duplicates.every(d => d.reason === 'intentional_evo_custom_symbol_block_g999_g1004'));
  assert.equal(glyphIndexToChar(718), '\u2641');
});

test('KAN4 interleaved and KAN6 SOA keyframe parsers decode translation/rotation/scale tracks accurately', () => {
  // Synthetic KAN4 (21B interleaved: u32 tick + 4x f32 value + u8 interp)
  const k4 = Buffer.alloc(4 + 21 + 4 + 21 + 4);
  k4.writeUInt32LE(1, 0);
  k4.writeUInt32LE(15, 4); // tick
  k4.writeFloatLE(1.5, 8);
  k4.writeFloatLE(2.5, 12);
  k4.writeFloatLE(3.5, 16);
  k4.writeFloatLE(0, 20);
  k4[24] = 4;
  k4.writeUInt32LE(1, 25);
  k4.writeUInt32LE(30, 29); // tick
  k4.writeFloatLE(0, 33);
  k4.writeFloatLE(0, 37);
  k4.writeFloatLE(0, 41);
  k4.writeFloatLE(1, 45);
  k4[49] = 4;
  k4.writeUInt32LE(0, 50);

  const p4 = parseKan4Chunk('KAN4', k4);
  assert.equal(p4.trailingBytes, 0);
  assert.deepEqual(p4.tracks.translation[0].value, [1.5, 2.5, 3.5, 0]);
  assert.equal(p4.tracks.translation[0].tick, 15);
  assert.deepEqual(p4.tracks.rotation[0].value, [0, 0, 0, 1]);
  assert.equal(p4.tracks.rotation[0].tick, 30);

  // Synthetic KAN6: 40B header (2 translation keys) + 2*21B SOA
  const k6 = Buffer.alloc(40 + 2 * 21);
  k6.writeUInt32LE(2, 0);
  k6.writeFloatLE(10, 40);
  k6.writeFloatLE(20, 44);
  k6.writeFloatLE(30, 48);
  k6.writeFloatLE(11, 56);
  k6.writeFloatLE(21, 60);
  k6.writeFloatLE(31, 64);
  k6.writeUInt16LE(0, 72);
  k6.writeUInt16LE(16, 74);
  const p6 = parseKan6Chunk('KAN6', k6);
  assert.equal(p6.trailingBytes, 0);
  assert.equal(p6.tracks.translation.length, 2);
  assert.equal(p6.tracks.translation[1].tick, 16);
  assert.deepEqual(p6.tracks.translation[1].value, [11, 21, 31, 0]);
});

test('Map collision classifier, ground-height query, EN2, OP2, and BMH parsers work correctly', () => {
  // Build synthetic IT3 with a CA node containing 1 flat floor triangle at y=3.5 and 1 vertical wall triangle.
  const verts = Buffer.alloc(6 * 40);
  const pts = [
    [0, 3.5, 0], [10, 3.5, 0], [0, 3.5, 10], // flat floor
    [0, 0, 0], [0, 5, 0], [0, 0, 10],        // vertical wall (normal X)
  ];
  for (let i = 0; i < pts.length; i++) {
    verts.writeFloatLE(pts[i][0], i * 40);
    verts.writeFloatLE(pts[i][1], i * 40 + 4);
    verts.writeFloatLE(pts[i][2], i * 40 + 8);
  }
  const faces = Buffer.alloc(6 * 2);
  for (let i = 0; i < 6; i++) faces.writeUInt16LE(i, i * 2);

  const syntheticIt3 = {
    format: 'falcom-it3-scene',
    nodes: [
      {
        index: 0,
        name: 'CA',
        parentIndex: null,
        matrix4x4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        rty2: {materialVariant: 8},
        meshes: [{groups: [{nv: 6, ni: 6, material: 0, vertices: verts, faces}]}],
      },
    ],
  };

  const col = extractMapCollision(syntheticIt3);
  assert.equal(col.counts.floors, 1);
  assert.equal(col.counts.walls, 1);
  assert.equal(col.counts.stairs, 0);
  const hit = sampleGroundHeight(col, 2, 2);
  assert.deepEqual(hit, {y: 3.5, surface: 'floor', slopeDeg: 0});
  assert.equal(sampleGroundHeight(col, 50, 50), null);

  const glb = buildCollisionGlb(col);
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');

  // EN2 Z-up -> Y-up conversion
  const en2Buf = Buffer.alloc(4 + 108);
  en2Buf.writeUInt32LE(1, 0);
  en2Buf.writeFloatLE(10, 4); // raw X
  en2Buf.writeFloatLE(50, 8); // raw Z_depth
  en2Buf.writeFloatLE(3, 12); // raw Y_height
  en2Buf.writeUInt32LE(0x210178, 4 + 64);
  const en2 = parseEn2(en2Buf);
  assert.deepEqual(en2.entrances[0].triggerBoxMin, [10, 3, 50]);
  assert.equal(en2.entrances[0].destFileIdHex, '0x210178');

  // OP2 prop record
  const op2Buf = Buffer.alloc(18 + 80);
  op2Buf.write('__OPS__VER__AC__', 0, 'ascii');
  op2Buf.writeUInt16LE(1, 16);
  op2Buf.write('T31dor00.it3', 18, 'ascii');
  op2Buf.writeFloatLE(12, 18 + 16);
  op2Buf.writeFloatLE(34, 18 + 20);
  op2Buf.writeFloatLE(5, 18 + 24);
  const op2 = parseOp2(op2Buf);
  assert.equal(op2.objects[0].modelName, 'T31dor00.it3');
  assert.deepEqual(op2.objects[0].pos, [12, 5, 34]);

  // BMH 17x17 grid
  const bmhBuf = Buffer.alloc(294);
  bmhBuf[5] = 1;
  const bmh = parseBmh(bmhBuf);
  assert.equal(bmh.width, 17);
  assert.equal(bmh.height, 17);
  assert.equal(bmh.blockedTiles, 1);
});

test('Battle tables, AS script, EFF, EPS, AT9 loop points, and VAG ADPCM loops parse accurately', () => {
  const monsBuf = Buffer.alloc(8);
  monsBuf.writeUInt32LE(0x3000d2, 0);
  assert.equal(parseTMons(monsBuf).items[0].msFileIdHex, '0x3000d2');

  const msasBuf = Buffer.alloc(8);
  msasBuf.writeUInt32LE(0x3000d2, 0);
  msasBuf.writeUInt32LE(0x300029, 4);
  assert.equal(parseTMsas(msasBuf).items[0].asFileIdHex, '0x300029');

  // Synthetic AS script: 1 chip + 0xFFFFFFFF + 2 action slots
  const asBuf = Buffer.alloc(30);
  asBuf.writeUInt16LE(14, 0);
  asBuf.writeUInt16LE(18, 2);
  asBuf.writeUInt32LE(0x090014, 6);
  asBuf.writeUInt32LE(0xffffffff, 10);
  asBuf.writeUInt16LE(20, 14);
  asBuf.writeUInt16LE(24, 16);
  const as = parseAsScript(asBuf, 0x300029);
  assert.equal(as.chipCount, 1);
  assert.equal(as.actionCount, 2);
  assert.equal(as.actions[0].valid, true);

  // Synthetic EFF
  const effBuf = Buffer.alloc(48);
  effBuf.write('EF20', 0, 'ascii');
  effBuf.write('test_fx', 4, 'ascii');
  effBuf.writeUInt16LE(3, 26);
  effBuf.write('tx0001.itp', 28, 'ascii');
  const eff = parseEff(effBuf);
  assert.equal(eff.emitterCount, 3);
  assert.deepEqual(eff.textures, ['tx0001.itp']);

  // Synthetic EPS
  const epsBuf = Buffer.alloc(4 + 76);
  epsBuf.writeUInt32LE(1, 0);
  epsBuf.write('mpC03.eff', 12, 'ascii');
  epsBuf.writeFloatLE(4.5, 28);
  const eps = parseEps(epsBuf);
  assert.equal(eps.instances[0].effName, 'mpC03.eff');
  assert.equal(eps.instances[0].pos[0], 4.5);

  // Synthetic AT9 RIFF WAVE with fmt, fact, smpl loop chunks
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(0xfffe, 0);
  fmt.writeUInt16LE(2, 2);
  fmt.writeUInt32LE(48000, 4);
  const fact = Buffer.alloc(8);
  fact.writeUInt32LE(96000, 0); // 2.0 sec
  const smpl = Buffer.alloc(60);
  smpl.writeUInt32LE(1, 28);
  smpl.writeUInt32LE(24000, 44); // 0.5 sec
  smpl.writeUInt32LE(72000, 48); // 1.5 sec
  const mkChunk = (tag, body) => {
    const h = Buffer.alloc(8);
    h.write(tag, 0, 'ascii');
    h.writeUInt32LE(body.length, 4);
    return Buffer.concat([h, body]);
  };
  const body = Buffer.concat([Buffer.from('WAVE'), mkChunk('fmt ', fmt), mkChunk('fact', fact), mkChunk('smpl', smpl)]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  const at9 = parseAt9Header(Buffer.concat([riff, body]));
  assert.equal(at9.durationSec, 2);
  assert.equal(at9.hasLoop, true);
  assert.equal(at9.loopStartSec, 0.5);
  assert.equal(at9.loopEndSec, 1.5);

  // Synthetic VAGp with loop start (block 1) and loop end (block 3)
  const vag = Buffer.alloc(48 + 4 * 16);
  vag.write('VAGp', 0, 'ascii');
  vag.writeUInt32BE(64, 12);
  vag.writeUInt32BE(22050, 16);
  vag.write('se_test', 32, 'ascii');
  vag[48 + 1 * 16 + 1] = 0x06;
  vag[48 + 3 * 16 + 1] = 0x03;
  const pv = parseVagHeader(vag);
  assert.equal(pv.hasLoop, true);
  assert.equal(pv.loopStartSample, 28);
  assert.equal(pv.loopEndSample, 112);
});

test('Generated Android test scene bundle (t3100) artifacts are valid JSON/PNG/GLB and pass NPC ground check', (t) => {
  const root = path.resolve(process.env.BROOK_ASSETS || 'build/readable-assets','test-scene/t3100');
  if (!process.env.BROOK_ASSETS && !fs.existsSync(path.join(root, 'scene-bundle.json'))) return t.skip('No scene bundle');

  const bundle = JSON.parse(fs.readFileSync(path.join(root, 'scene-bundle.json'), 'utf8'));
  assert.equal(bundle.sceneCode, 't3100');
  assert.ok(bundle.stats.visualTriangles > 20000);
  assert.ok(bundle.stats.collisionFloors > 200);
  assert.ok(bundle.stats.collisionStairs > 0);
  assert.equal(bundle.stats.matchedMbin, bundle.stats.dialogueLines);

  // Verify GLB headers
  const visualGlb = fs.readFileSync(path.join(root, bundle.assets.visualMapGlb));
  assert.equal(visualGlb.toString('ascii', 0, 4), 'glTF');
  const colGlb = fs.readFileSync(path.join(root, bundle.assets.collisionDebugGlb));
  assert.equal(colGlb.toString('ascii', 0, 4), 'glTF');

  // Verify Minimap PNG signature
  const mmPng = fs.readFileSync(path.join(root, bundle.assets.minimapPng));
  assert.deepEqual([...mmPng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

  // Verify NPC ground-height verification in collision JSON
  const colJson = JSON.parse(fs.readFileSync(path.join(root, bundle.assets.collisionJson), 'utf8'));
  const arisa = colJson.npcGroundVerification.find(x => x.name === '亞莉瑟');
  assert.ok(arisa);
  assert.equal(arisa.deltaY, 0);
});
