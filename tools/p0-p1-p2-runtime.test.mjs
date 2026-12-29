import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CODEX_DIR_NAMES,
  ITC_DIR_NAMES,
  codexDirToItcDir,
  itcDirToCodexDir,
  computeRgbaAlphaBounds,
} from './p0-scene-runtime.mjs';
import { disassembleAsActionSnippet, parseEffDeep } from './p1-semantics-battle.mjs';
import { isMiniArchive, parseMiniArchive, parseMonsnoteDt2 } from './p2-media-coverage.mjs';

const OUT = path.resolve(process.env.BROOK_ASSETS || 'build/readable-assets');
const artifactTest=process.env.BROOK_ASSETS || fs.existsSync(OUT) ? test : test.skip;
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(OUT, rel), 'utf8'));

// --- Unit tests for core algorithms ---

test('P0-2: Codex <-> Falcom ITC direction conversion is an exact bijection matching visual ch00060 verification', () => {
  const expectedPairs = [
    ['S', 0, 6],
    ['SE', 1, 5],
    ['E', 2, 4],
    ['NE', 3, 3],
    ['N', 4, 2],
    ['NW', 5, 1],
    ['W', 6, 0],
    ['SW', 7, 7],
  ];
  for (const [name, codexIdx, itcIdx] of expectedPairs) {
    assert.equal(CODEX_DIR_NAMES[codexIdx], name);
    assert.equal(ITC_DIR_NAMES[itcIdx], name);
    assert.equal(codexDirToItcDir(codexIdx), itcIdx);
    assert.equal(itcDirToCodexDir(itcIdx), codexIdx);
  }
});

test('P0-2: computeRgbaAlphaBounds measures exact pixel bounding box and foot anchor', () => {
  const w = 10, h = 20;
  const rgba = Buffer.alloc(w * h * 4, 0);
  // Draw opaque pixel block at x=4..5, y=10..15 (bottom row y=15 => footY=16/20=0.8, footX=5/10=0.5)
  for (let y = 10; y <= 15; y++) {
    for (let x = 4; x <= 5; x++) {
      const o = (y * w + x) * 4;
      rgba[o] = 255; rgba[o + 1] = 255; rgba[o + 2] = 255; rgba[o + 3] = 255;
    }
  }
  const b = computeRgbaAlphaBounds(rgba, w, h);
  assert.equal(b.empty, false);
  assert.equal(b.minX, 4);
  assert.equal(b.maxX, 5);
  assert.equal(b.minY, 10);
  assert.equal(b.maxY, 15);
  assert.deepEqual(b.footAnchor, [0.5, 0.8]);
});

test('P1-7: disassembleAsActionSnippet decodes verified AS opcodes (0x1B, 0x02, 0x06, 0x07, 0x00)', () => {
  const sample = Buffer.from([
    0x1b, 0xff, 0x00, // SelectSubChip(255, 0)
    0x02, 0xff, 0x01, // SetChipFrame(255, 1)
    0x06, 0x28, 0x00, 0x00, 0x00, // Sleep(40ms)
    0x07, // Update
    0x00, // End
  ]);
  const res = disassembleAsActionSnippet(sample, 0, 16);
  assert.equal(res.stoppedReason, 'End');
  assert.equal(res.instructions.length, 5);
  assert.equal(res.instructions[0].name, 'SelectSubChip');
  assert.equal(res.instructions[2].args.durationMs, 40);
});

test('P1-9: parseEffDeep handles legacy magic-less 0x00000000 EFF files cleanly', () => {
  const legacy = Buffer.alloc(19408, 0);
  Buffer.from('root\0', 'ascii').copy(legacy, 101);
  const res = parseEffDeep(legacy, 'null.eff');
  assert.equal(res.isLegacyNoMagic, true);
  assert.equal(res.byteLength, 19408);
});

test('P2-12: parseMiniArchive & parseMonsnoteDt2 decode binary containers accurately', () => {
  // Synthetic 1-entry mini-archive
  const ma = Buffer.alloc(16 + 32 + 4, 0);
  for (let i = 0; i < 4; i++) ma.writeUInt32LE(1, i * 4);
  Buffer.from('ch03000.itc\0', 'ascii').copy(ma, 16);
  ma.writeUInt32LE(48, 32);
  ma.writeUInt32LE(4, 36);
  assert.equal(isMiniArchive(ma), true);
  const parsedMa = parseMiniArchive(ma);
  assert.equal(parsedMa.count, 1);
  assert.equal(parsedMa.entries[0].name, 'ch03000.itc');
  assert.equal(parsedMa.allValidBounds, true);

  // Synthetic 2-record monsnote.dt2
  const dt2 = Buffer.alloc(8 + 4 + 8 + 6, 0);
  dt2.writeUInt32LE(0x003000d2, 0);
  dt2.writeUInt32LE(4, 4);
  dt2.writeUInt32LE(0x003000d3, 12);
  dt2.writeUInt32LE(6, 16);
  const parsedDt2 = parseMonsnoteDt2(dt2);
  assert.equal(parsedDt2.recordCount, 2);
  assert.equal(parsedDt2.exactFullConsumption, true);
  assert.equal(parsedDt2.records[0].msFileIdHex, '0x3000d2');
});

// --- Real-sample artifact verification tests ---

artifactTest('Real artifacts P0-1: map-town-mapping.json & audit resolve t3100 -> 120 蔡斯市・市街區 while keeping raw townId=1', () => {
  const mapping = readJson('map-town-mapping.json');
  const audit = readJson('map-town-audit.json');
  assert.equal(audit.totalScenariosAudited, 427);
  assert.equal(audit.t3100Audit.rawHdrTown, 1);
  assert.equal(audit.t3100Audit.resolvedTownId, 120);
  assert.equal(audit.t3100Audit.resolvedTownName, '蔡斯市・市街區');
  assert.equal(mapping.mappings.length, 427);
});

artifactTest('Real artifacts P0-2: ch00060 manifest.json, clips.json & animation.json match Codex contract and true S=slot6 layout', () => {
  const manifest = readJson('test-scene/t3100/characters/ch00060/manifest.json');
  const clips = readJson('test-scene/t3100/characters/ch00060/clips.json');
  const anim = readJson('test-scene/t3100/characters/ch00060/animation.json');
  assert.equal(manifest.frames.length, 64);
  assert.equal(clips.idle.length, 8);
  assert.equal(clips.walk.length, 8);
  assert.equal(clips.run.length, 8);
  // Codex dir 0 = S => itcDir 6 => idle slot 6, walk slots [6, 14, 22, 30, 38, 46, 54, 62]
  assert.equal(clips.idle[0][0].index, 6);
  assert.deepEqual(clips.walk[0].map((f) => f.index), [6, 14, 22, 30, 38, 46, 54, 62]);
  assert.equal(anim.mirroringRule.usesHorizontalMirroring, false);
  assert.ok(fs.existsSync(path.join(OUT, 'test-scene/t3100/characters/ch00060/frames/frame_006.png')));
});

artifactTest('Real artifacts P0-3: t3100 NPCs fix 溫斯, verify 6/6 real NPCs grounded at 0.0000m, skip 8 auxiliaries', () => {
  const npcs = readJson('test-scene/t3100/npc-runtime.json');
  const audit = readJson('test-scene/t3100/npc-ground-audit.json');
  const events = readJson('test-scene/t3100/event-runtime.json');
  const spawns = readJson('test-scene/t3100/spawn-points.json');
  assert.equal(npcs.npcs[0].name, 'ｴｽｶﾚｰﾀｽﾚｯﾄﾞ');
  assert.equal(npcs.npcs[5].name, '溫斯');
  assert.equal(audit.totals.realNpcCount, 6);
  assert.equal(audit.totals.realNpcGroundedPass, 6);
  assert.equal(audit.totals.auxiliarySkippedCount, 8);
  assert.equal(audit.totals.maxRealNpcAbsDeltaYMeters, 0);
  assert.equal(events.triggerEvents.length, 2);
  assert.equal(events.lookPoints.length, 1);
  assert.equal(spawns.en2Entrances.length, 22);
});

artifactTest('Real artifacts P0-4 & P0-5: t3100 collision adjacency/layers and 7 ready multi-scene neighbors', () => {
  const adj = readJson('test-scene/t3100/collision-adjacency.json');
  const layers = readJson('test-scene/t3100/collision-layers.json');
  const dyn = readJson('test-scene/t3100/dynamic-colliders.json');
  const trans = readJson('test-scene/t3100/scene-transitions.json');
  const deps = readJson('test-scene/t3100/scene-dependencies.json');
  assert.equal(adj.summary.walkableTriangleCount, 308);
  assert.ok(layers.multiLayerXzOverlapCount > 0);
  assert.ok(dyn.identifiedDynamicElements.length >= 2);
  assert.equal(trans.activeTransitions, 20);
  assert.equal(deps.adjacentScenesReadyCount, 7);
});

artifactTest('Real artifacts P1-6..10: scenario semantics, battle AS/MS, EF20 & Khronos glTF-Validator report', () => {
  const ops = readJson('scenario-semantics/opcode-semantics.json');
  const expr = readJson('scenario-semantics/expression-semantics.json');
  const asOps = readJson('battle-animation/as-opcodes.json');
  const stats = readJson('battle-data/enemy-stats.json');
  const ai = readJson('battle-data/enemy-ai.json');
  const eff = readJson('effects-runtime/effect-runtime-schema.json');
  const gltf = readJson('gltf-audit/gltf-validation-report.json');
  const skel = readJson('gltf-audit/skeleton-audit.json');
  assert.equal(ops.t3100CoveragePercent, 100);
  assert.equal(expr.codexFirstCompileErrorResolution.exactSemanticsOfAttr66.attrId, 66);
  assert.equal(asOps.totalAsScriptsAnalyzed, 230);
  assert.equal(stats.totalEnemies, 302);
  assert.equal(stats.unverifiedFormulas.damage, 'unknown');
  assert.ok(ai.totalAiBlocksExtracted > 3000);
  assert.equal(eff.totalEffFilesInPsarc, 2102);
  assert.equal(eff.legacyNoMagicCount, 2);
  assert.equal(gltf.totalGlbFiles, 22);
  assert.equal(gltf.khronosOfficialValidator.zeroErrorCount, 20);
  assert.equal(skel.skinnedModelsCount, 2);
});

artifactTest('Real artifacts P2-11, P2-12 & Handoff V2: UI/media, 76/76 formerly indexed files parsed & manifest/issues/MD present', () => {
  const cov = readJson('coverage-v2.json');
  const manifest = readJson('runtime-manifest.json');
  const issues = readJson('remaining-issues.json');
  const ui = readJson('ui-media/ui-runtime.json');
  const portraits = readJson('ui-media/portrait-index.json');
  const minimap = readJson('ui-media/minimap-transform.json');
  const media = readJson('ui-media/media-runtime.json');

  assert.equal(cov.formerly76IndexedFilesAudit.mcc.parsedCount, 63);
  assert.equal(cov.formerly76IndexedFilesAudit.dat.parsedCount, 12);
  assert.equal(cov.formerly76IndexedFilesAudit.dt2.recordCount, 302);
  assert.equal(cov.formerly76IndexedFilesAudit.dt2.exactFullConsumption, true);
  assert.equal(minimap.totalMinimaps, 184);
  assert.ok(portraits.totalPortraitGroups > 250);
  assert.equal(media.archiveSummaryData0.totalFiles, 33295);
  assert.equal(ui.nineSliceWindowMetadata.status, 'unknown');
  assert.equal(manifest.t3100AndroidIntegrationReadiness.readyForAndroidIntegrationTest, true);
  assert.ok(issues.issues.length >= 5);
  assert.ok(fs.existsSync(path.join(OUT, 'ENGINE_HANDOFF_V2.md')));
});
