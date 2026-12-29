import fs from 'node:fs';
import {basename, dirname, extname, join, resolve} from 'node:path';
import {openArchiveSource} from './plain-source.mjs';
import {archive} from './psarc.mjs';
import {parseFnt, renderFontSheetPng} from './fnt.mjs';
import {buildVfntDictObject, VFNT_GLYPH_COUNT} from './vfnt-map.mjs';
import {parseMbin, renderMbinPreviewPng} from './mbin.mjs';
import {itpToPng, parseItp} from './itp.mjs';
import {parseItc, renderItcFramesToPng} from './itc.mjs';
import {parseIt3, renderIt3TexturesToPng} from './it3.mjs';
import {buildIt3Glb, buildIt3Gltf, buildIt3ObjMtl} from './it3-gltf.mjs';
import {linkScenarioDialogue, parseEvoScenario} from './scenario-evo.mjs';
import {parseDtTable, SUPPORTED_DT_PATTERN} from './dt-tables.mjs';
import {names as parseNameTable} from './name-table.mjs';

const USAGE = `用法:
  node tools/parse-assets.mjs --inspect <包路径> <包内文件名>
  node tools/parse-assets.mjs --inspect <独立文件路径(.itp|.itc|.it3|.mbin|.fnt|.bin|._dt)>
  node tools/parse-assets.mjs --convert <包路径> <包内文件名> <新输出文件或目录> [选项]
  node tools/parse-assets.mjs --convert <独立文件路径> <新输出文件或目录> [选项]
  node tools/parse-assets.mjs --verify <包路径> [--type all|itp|itc|it3|mbin|fnt|scenario|dt] [--filter 模式] [--audio data0.psarc]

转换选项:
  --font <vitafont2bit.fnt>   渲染独立 .mbin 预览图时指定字库（从 PSARC 读取时自动加载包内字库）
  --audio <data0.psarc>       解析 scenario/*.bin 时关联 data0.psarc 中的 data_3rd/talk/*.at9 语音文件
  --format <all|glb|gltf|obj> 导出 .it3 3D 网格格式（默认 all；或由输出扩展名 .glb/.gltf/.obj 自动判定）
  --entry <序号>              仅渲染 .mbin 中指定序号的台词
  --max-entries <数量>        渲染 .mbin 预览图的最大非空台词条数（默认 10）
  --start <字形序号>          渲染 .fnt 字表起始字形索引（默认 0）
  --count <字形数量>          渲染 .fnt 字表字形数量（默认 512）
  --cols <列数>               渲染 .fnt 字表每行列数（默认 32）
  --rgba                      将索引色 .itp 展开为 32-bit RGBA PNG（默认保留 8-bit 索引 PNG）`;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function parseCli(argv) {
  let mode = null;
  const opts = {
    type: 'all',
    filter: null,
    fontPath: null,
    audioPath: null,
    format: 'all',
    entryIndex: null,
    maxEntries: 10,
    start: 0,
    count: 512,
    cols: 32,
    rgba: false,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return {help: true};
    if (['--inspect', '--convert', '--verify'].includes(a)) {
      if (mode !== null) return {error: true};
      mode = a;
    } else if (a === '--type') opts.type = argv[++i];
    else if (a === '--filter') opts.filter = argv[++i];
    else if (a === '--font') opts.fontPath = argv[++i];
    else if (a === '--audio') opts.audioPath = argv[++i];
    else if (a === '--format') opts.format = argv[++i];
    else if (a === '--entry') opts.entryIndex = Number(argv[++i]);
    else if (a === '--max-entries') opts.maxEntries = Number(argv[++i]);
    else if (a === '--start') opts.start = Number(argv[++i]);
    else if (a === '--count') opts.count = Number(argv[++i]);
    else if (a === '--cols') opts.cols = Number(argv[++i]);
    else if (a === '--rgba') opts.rgba = true;
    else if (a.startsWith('--')) return {error: true};
    else positional.push(a);
  }

  if (!mode) mode = '--inspect';
  if (!['all', 'itp', 'itc', 'it3', 'mbin', 'fnt', 'scenario', 'dt'].includes(opts.type)) return {error: true};
  if (!['all', 'glb', 'gltf', 'obj', 'meta'].includes(opts.format)) return {error: true};
  if (mode === '--inspect' && ![1, 2].includes(positional.length)) return {error: true};
  if (mode === '--convert' && ![2, 3].includes(positional.length)) return {error: true};
  if (mode === '--verify' && positional.length !== 1) return {error: true};
  return {mode, opts, positional};
}

function detectAssetType(name, buf) {
  const ext = extname(name).toLowerCase();
  if (ext === '.fnt' || (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'VFNT')) return 'fnt';
  if (ext === '.itc' || (buf.length >= 4 && ['V101', 'V102'].includes(buf.toString('ascii', 0, 4)))) return 'itc';
  if (ext === '.it3' || (buf.length >= 8 && buf.toString('ascii', 0, 4) === 'INFO' && buf.readUInt32LE(4) === 140)) return 'it3';
  if (ext === '.mbin') return 'mbin';
  if (ext === '._dt') return 'dt';
  if (ext === '.bin' || ext === '._sn') {
    if (buf.length >= 100) {
      const stringsOff = buf.readUInt16LE(90);
      if (stringsOff >= 100 && stringsOff + 10 <= buf.length && buf.toString('ascii', stringsOff, stringsOff + 10) === '@FileName\0') {
        return 'scenario';
      }
    }
  }
  if (ext === '.itp') return 'itp';
  const u0 = buf.length >= 4 ? buf.readUInt32LE(0) : 0;
  if ((u0 >= 999 && u0 <= 1006) || u0 === 0xff505449 || (u0 & 0x40000000) !== 0) return 'itp';
  throw new Error(`无法识别资源子格式: ${name}`);
}

function writeNewFile(destPath, data) {
  fs.mkdirSync(dirname(destPath), {recursive: true});
  const fd = fs.openSync(destPath, 'wx');
  let ok = false;
  try {
    fs.writeFileSync(fd, data);
    ok = true;
  } finally {
    fs.closeSync(fd);
    if (!ok && fs.existsSync(destPath)) fs.unlinkSync(destPath);
  }
}

function buildTalkIndex(audioPath, inputOpts) {
  if (!audioPath) return null;
  const src0 = openArchiveSource(audioPath, inputOpts);
  try {
    const arc0 = archive(src0);
    const map = new Map();
    for (const f of arc0.files) {
      if (!f.name.startsWith('data_3rd/talk/')) continue;
      const m = f.name.match(/(\d+)\.at9$/i);
      if (m) map.set(Number(m[1]), f.name);
    }
    return map;
  } finally {
    src0.close();
  }
}

function loadInput(positional, isConvert, inputOpts) {
  const hasEntryArg = isConvert ? positional.length === 3 : positional.length === 2;
  if (!hasEntryArg) {
    const filePath = resolve(positional[0]);
    const buf = fs.readFileSync(filePath);
    return {
      name: basename(filePath),
      buf,
      loadFont() {
        return inputOpts.fontPath ? parseFnt(fs.readFileSync(resolve(inputOpts.fontPath))) : null;
      },
      loadSiblingMbin() {
        return null;
      },
      loadNameMap() {
        return null;
      },
      close() {},
    };
  }

  const arcPath = positional[0];
  const entryQuery = positional[1];
  const src = openArchiveSource(arcPath, inputOpts);
  try {
    const arc = archive(src);
    const entry = arc.findEntry(entryQuery);
    check(entry !== undefined, `归档内找不到文件: ${entryQuery}`);
    const buf = Buffer.concat([...arc.chunks(entry)]);
    return {
      archive: basename(arcPath),
      name: entry.name,
      buf,
      loadFont() {
        if (inputOpts.fontPath) return parseFnt(fs.readFileSync(resolve(inputOpts.fontPath)));
        const fntEntry = arc.findEntry('data_3rd/system/vitafont2bit.fnt');
        if (!fntEntry) return null;
        return parseFnt(Buffer.concat([...arc.chunks(fntEntry)]));
      },
      loadSiblingMbin(stem) {
        const mbinEntry = arc.findEntry(`data_3rd/msg/${stem}.mbin`);
        if (!mbinEntry) return null;
        return parseMbin(Buffer.concat([...arc.chunks(mbinEntry)]));
      },
      loadNameMap() {
        const ntEntry = arc.findEntry('data_3rd/text/t_name._dt');
        if (!ntEntry) return null;
        const rows = parseNameTable(Buffer.concat([...arc.chunks(ntEntry)]));
        return new Map(rows.filter(r => r.list === 1).map(r => [r.id, r.candidate]));
      },
      close() {
        src.close();
      },
    };
  } catch (err) {
    src.close();
    throw err;
  }
}

function summarizeAsset(type, name, buf) {
  if (type === 'fnt') {
    const f = parseFnt(buf);
    return {
      type: 'fnt',
      name,
      bytes: buf.length,
      magic: f.magic,
      height: f.height,
      bpp: f.bpp,
      spaceWidth: f.spaceWidth,
      glyphCount: f.glyphCount,
      unicodeMappedGlyphs: VFNT_GLYPH_COUNT,
      nonEmptyGlyphs: f.nonEmptyGlyphs,
      minWidth: f.minWidth,
      maxWidth: f.maxWidth,
      bitmapBytes: f.bitmapBytes,
      totalColumns: f.totalColumns,
    };
  }
  if (type === 'mbin') {
    const m = parseMbin(buf);
    return {
      type: 'mbin',
      name,
      bytes: buf.length,
      count: m.count,
      nonEmptyCount: m.nonEmptyCount,
      kindCounts: m.kindCounts,
      totalVoiceTags: m.totalVoiceTags,
      sampleEntries: m.entries
        .filter(e => !e.empty)
        .slice(0, 8)
        .map(e => ({
          index: e.index,
          kind: e.kindName,
          charId: e.charId,
          charRole: e.charRole,
          speakerText: e.speakerText,
          text: e.text,
          audioVoiceIds: e.audioVoiceIds,
          lineIds: e.lineIds,
          portraitIds: e.portraitIds,
        })),
    };
  }
  if (type === 'itp') {
    const parsed = parseItp(buf);
    return {
      type: 'itp',
      name,
      bytes: buf.length,
      headTag: parsed.headTag,
      width: parsed.width,
      height: parsed.height,
      baseFormat: parsed.baseFormatName,
      swizzle: parsed.swizzleName,
      compression: parsed.compressionName,
      paletteSize: parsed.palette?.colors?.length ?? null,
      mipmaps: parsed.mipmaps.length,
    };
  }
  if (type === 'itc') {
    const parsed = parseItc(buf, {decodeFrames: false});
    return {
      type: 'itc',
      name,
      bytes: buf.length,
      magic: parsed.magic,
      totalSlots: parsed.totalSlots,
      activeFrames: parsed.activeFrames,
      sharedPaletteSize: parsed.sharedPaletteSize,
      frames: parsed.frames.map(f => ({
        index: f.index,
        order: f.order,
        width: f.width,
        height: f.height,
        byteLength: f.byteLength,
        offset: [f.offsetX, f.offsetY],
        scale: [f.scaleX, f.scaleY],
        format: f.itpHeader.headTag,
      })),
    };
  }
  if (type === 'it3') {
    const parsed = parseIt3(buf, {decodeTextures: false, decodeMeshes: true, decodeMaterials: true});
    return {
      type: 'it3',
      name,
      bytes: buf.length,
      totalChunks: parsed.totalChunks,
      chunkCounts: parsed.chunkCounts,
      nodeCount: parsed.nodeCount,
      meshNodeCount: parsed.meshNodeCount,
      totalSubmeshes: parsed.totalSubmeshes,
      totalVertices: parsed.totalVertices,
      totalTriangles: parsed.totalTriangles,
      textureCount: parsed.textureCount,
      animationChunkCount: parsed.animationChunkCount,
      rootNodes: parsed.rootNodes,
      textures: parsed.textures.map(t => ({
        index: t.index,
        name: t.name,
        width: t.width,
        height: t.height,
        byteLength: t.byteLength,
        ownerNode: t.ownerNode,
        format: t.itpHeader.headTag,
      })),
      sampleNodes: parsed.nodes.slice(0, 10).map(n => ({
        name: n.name,
        parent: n.parent,
        children: n.children,
        bbox: n.bbox,
        meshes: n.meshes.map(({groups: _g, ...m}) => m),
        materials: n.materials ? {count: n.materials.count, items: n.materials.items?.slice(0, 4)} : null,
      })),
    };
  }
  if (type === 'scenario') {
    const sc = parseEvoScenario(buf, {disassemble: true});
    const totalInstructions = sc.functions.reduce((sum, fn) => sum + fn.instructionCount, 0);
    return {
      type: 'scenario',
      name,
      bytes: buf.length,
      format: sc.format,
      mapName: sc.mapName,
      location: sc.location,
      town: sc.town,
      mapDefaultBgm: sc.mapDefaultBgm,
      counts: sc.counts,
      totalInstructions,
      dialogueRefCount: sc.dialogueRefs.length,
      menuCount: sc.menus.length,
      referencedBgms: sc.referencedBgms,
      referencedVideos: sc.referencedVideos,
      sampleMenus: sc.menus.slice(0, 5),
      sampleEvoStrings: sc.evoTable ? sc.evoTable.strings.slice(0, 8) : [],
    };
  }
  if (type === 'dt') {
    const parsed = parseDtTable(buf, name);
    const items = parsed.entries || parsed.pages || parsed.sections || [];
    return {
      type: 'dt',
      name,
      bytes: buf.length,
      format: parsed.format,
      count: parsed.count ?? parsed.sectionCount,
      sample: items.slice(0, 5),
    };
  }
  throw new Error(`未知类型: ${type}`);
}

function formatMbinScript(entries) {
  const lines = [];
  for (const e of entries) {
    if (e.empty) continue;
    const hdr = [`#${e.index}`, e.kindName, e.speakerText || e.charRole];
    if (e.audioVoiceIds?.length) hdr.push(e.audioVoiceIds.join(','));
    if (e.portraitIds?.length) hdr.push(e.portraitIds.join(','));
    lines.push(`[${hdr.join(' | ')}]`);
    lines.push(e.text);
    lines.push('');
  }
  return lines.join('\n');
}

function convertAsset(type, input, outArg, opts) {
  const outPath = resolve(outArg);
  const outExt = extname(outPath).toLowerCase();

  if (type === 'itp') {
    const parsed = parseItp(input.buf);
    const png = itpToPng(parsed, {indexed: !opts.rgba});
    const target = outExt === '.png' ? outPath : join(outPath, basename(input.name, extname(input.name)) + '.png');
    writeNewFile(target, png);
    return {type: 'itp', name: input.name, width: parsed.width, height: parsed.height, output: target, bytes: png.length};
  }

  if (type === 'itc') {
    const parsed = parseItc(input.buf, {decodeFrames: true});
    const rendered = renderItcFramesToPng(parsed);
    const manifestFrames = [];
    for (const f of rendered) {
      const fileName = `frame_${String(f.index).padStart(3, '0')}.png`;
      writeNewFile(join(outPath, fileName), f.png);
      manifestFrames.push({
        index: f.index,
        order: f.order,
        file: fileName,
        width: f.width,
        height: f.height,
        offset: [f.offsetX, f.offsetY],
        scale: [f.scaleX, f.scaleY],
        unknown: f.unknown,
      });
    }
    const manifestPath = join(outPath, 'manifest.json');
    writeNewFile(
      manifestPath,
      Buffer.from(
        JSON.stringify(
          {
            source: input.name,
            magic: parsed.magic,
            activeFrames: parsed.activeFrames,
            sharedPaletteSize: parsed.sharedPaletteSize,
            frames: manifestFrames,
          },
          null,
          2
        )
      )
    );
    return {type: 'itc', name: input.name, extractedFrames: rendered.length, outputDir: outPath};
  }

  if (type === 'it3') {
    const parsed = parseIt3(input.buf, {decodeTextures: true, decodeMeshes: true, decodeMaterials: true});
    if (outExt === '.glb') {
      const {glb, stats} = buildIt3Glb(parsed);
      writeNewFile(outPath, glb);
      return {type: 'it3', format: 'glb', name: input.name, output: outPath, bytes: glb.length, ...stats};
    }

    const renderedTex = renderIt3TexturesToPng(parsed);
    for (const t of renderedTex) {
      writeNewFile(join(outPath, 'textures', t.fileName), t.png);
    }

    const exported = [];
    const hasMeshes = (parsed.totalTriangles || 0) > 0;
    if (hasMeshes && (opts.format === 'all' || opts.format === 'glb')) {
      const {glb} = buildIt3Glb(parsed);
      writeNewFile(join(outPath, 'scene.glb'), glb);
      exported.push('scene.glb');
    }
    if (hasMeshes && (opts.format === 'all' || opts.format === 'gltf')) {
      const {gltf, bin} = buildIt3Gltf(parsed, {embedImages: false, textureDir: 'textures', binUri: 'scene.bin'});
      writeNewFile(join(outPath, 'scene.gltf'), Buffer.from(JSON.stringify(gltf, null, 2)));
      writeNewFile(join(outPath, 'scene.bin'), bin);
      exported.push('scene.gltf', 'scene.bin');
    }
    if (hasMeshes && (opts.format === 'all' || opts.format === 'obj')) {
      const {obj, mtl} = buildIt3ObjMtl(parsed, {mtlFileName: 'scene.mtl', textureDir: 'textures', bakeWorld: true});
      writeNewFile(join(outPath, 'scene.obj'), obj);
      writeNewFile(join(outPath, 'scene.mtl'), mtl);
      exported.push('scene.obj', 'scene.mtl');
    }

    const sceneJson = {
      source: input.name,
      byteLength: parsed.byteLength,
      totalChunks: parsed.totalChunks,
      chunkCounts: parsed.chunkCounts,
      nodeCount: parsed.nodeCount,
      meshNodeCount: parsed.meshNodeCount,
      totalSubmeshes: parsed.totalSubmeshes,
      totalVertices: parsed.totalVertices,
      totalTriangles: parsed.totalTriangles,
      textureCount: parsed.textureCount,
      animationChunkCount: parsed.animationChunkCount,
      rootNodes: parsed.rootNodes,
      textures: renderedTex.map(t => ({
        index: t.index,
        name: t.name,
        file: `textures/${t.fileName}`,
        width: t.width,
        height: t.height,
        ownerNode: t.ownerNode,
      })),
      nodes: parsed.nodes.map(({meshes, ...n}) => ({
        ...n,
        meshes: meshes.map(({groups: _g, ...m}) => m),
      })),
    };
    writeNewFile(join(outPath, 'scene.json'), Buffer.from(JSON.stringify(sceneJson, null, 2)));
    return {
      type: 'it3',
      name: input.name,
      nodes: parsed.nodeCount,
      triangles: parsed.totalTriangles || 0,
      extractedTextures: renderedTex.length,
      exportedModels: exported,
      outputDir: outPath,
    };
  }

  if (type === 'fnt') {
    const fnt = parseFnt(input.buf);
    if (outExt === '.png') {
      const sheet = renderFontSheetPng(fnt, {start: opts.start, count: opts.count, columns: opts.cols});
      writeNewFile(outPath, sheet.png);
      return {type: 'fnt', name: input.name, width: sheet.width, height: sheet.height, start: sheet.start, count: sheet.count, output: outPath};
    }
    const unicodeMap = buildVfntDictObject();
    const metaJson = Buffer.from(
      JSON.stringify(
        {
          source: input.name,
          magic: fnt.magic,
          height: fnt.height,
          bpp: fnt.bpp,
          spaceWidth: fnt.spaceWidth,
          glyphCount: fnt.glyphCount,
          unicodeMappedGlyphs: VFNT_GLYPH_COUNT,
          nonEmptyGlyphs: fnt.nonEmptyGlyphs,
          minWidth: fnt.minWidth,
          maxWidth: fnt.maxWidth,
          glyphWidths: fnt.glyphs.map(g => g.width),
        },
        null,
        2
      )
    );
    if (outExt === '.json') {
      writeNewFile(outPath, metaJson);
      return {type: 'fnt', name: input.name, glyphCount: fnt.glyphCount, output: outPath};
    }
    const sheet = renderFontSheetPng(fnt, {start: opts.start, count: opts.count, columns: opts.cols});
    writeNewFile(join(outPath, 'font.json'), metaJson);
    writeNewFile(join(outPath, 'unicode-map.json'), Buffer.from(JSON.stringify(unicodeMap, null, 2)));
    writeNewFile(join(outPath, 'atlas.png'), sheet.png);
    return {type: 'fnt', name: input.name, glyphCount: fnt.glyphCount, atlasGlyphs: sheet.count, outputDir: outPath};
  }

  if (type === 'mbin') {
    const mbin = parseMbin(input.buf);
    const jsonBuf = Buffer.from(
      JSON.stringify(
        {
          source: input.name,
          count: mbin.count,
          nonEmptyCount: mbin.nonEmptyCount,
          kindCounts: mbin.kindCounts,
          totalVoiceTags: mbin.totalVoiceTags,
          entries: mbin.entries,
        },
        null,
        2
      )
    );
    if (outExt === '.json') {
      writeNewFile(outPath, jsonBuf);
      return {type: 'mbin', name: input.name, count: mbin.count, nonEmptyCount: mbin.nonEmptyCount, output: outPath};
    }
    if (outExt === '.txt') {
      const txt = formatMbinScript(mbin.entries);
      writeNewFile(outPath, txt);
      return {type: 'mbin', name: input.name, count: mbin.count, nonEmptyCount: mbin.nonEmptyCount, output: outPath};
    }
    if (outExt === '.png') {
      const fnt = input.loadFont();
      check(fnt !== null, '渲染 .mbin 图片需要字库，请从 PSARC 直接读取或使用 --font 指定 vitafont2bit.fnt');
      const rendered = renderMbinPreviewPng(mbin, fnt, {entryIndex: opts.entryIndex, maxEntries: opts.maxEntries});
      writeNewFile(outPath, rendered.png);
      return {type: 'mbin', name: input.name, width: rendered.width, height: rendered.height, output: outPath};
    }
    writeNewFile(join(outPath, 'messages.json'), jsonBuf);
    writeNewFile(join(outPath, 'messages.txt'), formatMbinScript(mbin.entries));
    let previewPath = null;
    const fnt = input.loadFont();
    if (fnt) {
      const rendered = renderMbinPreviewPng(mbin, fnt, {entryIndex: opts.entryIndex, maxEntries: opts.maxEntries});
      previewPath = join(outPath, 'preview.png');
      writeNewFile(previewPath, rendered.png);
    }
    return {type: 'mbin', name: input.name, count: mbin.count, nonEmptyCount: mbin.nonEmptyCount, outputDir: outPath, previewRendered: previewPath !== null};
  }

  if (type === 'scenario') {
    const sc = parseEvoScenario(input.buf, {disassemble: true});
    const stem = basename(input.name, extname(input.name)).toLowerCase();
    const mbin = input.loadSiblingMbin(stem);
    const nameMap = input.loadNameMap();
    const talkByNum = buildTalkIndex(opts.audioPath, opts);
    const linked = linkScenarioDialogue(sc, mbin, {nameMap, talkByNum});

    const payload = {
      source: input.name,
      format: sc.format,
      mapName: sc.mapName,
      location: sc.location,
      town: sc.town,
      mapDefaultBgm: sc.mapDefaultBgm,
      counts: sc.counts,
      referencedBgms: sc.referencedBgms,
      referencedScenes: sc.referencedScenes,
      referencedVideos: sc.referencedVideos,
      stringTable: sc.stringTable,
      evoStrings: sc.evoTable?.strings || [],
      linked,
      functions: sc.functions,
    };
    const jsonBuf = Buffer.from(JSON.stringify(payload, null, 2));
    if (outExt === '.json') {
      writeNewFile(outPath, jsonBuf);
      return {
        type: 'scenario',
        name: input.name,
        functions: sc.functions.length,
        dialogueRefs: linked.totalDialogueRefs,
        matchedMbin: linked.matchedMbin,
        resolvedAudio: linked.resolvedAudio,
        output: outPath,
      };
    }
    const scriptLines = [`# ${sc.mapName} (${sc.location})`, ''];
    for (const d of linked.dialogue) {
      const voiceStr = d.audioFiles.map(a => a.file || a.tag).join(', ');
      scriptLines.push(`[fn#${d.funcIndex} @${d.offset} | mbin#${d.mbinIndex ?? '-'} | ${d.speaker || `char:${d.charId}`}${voiceStr ? ' | ' + voiceStr : ''}]`);
      scriptLines.push(d.text);
      scriptLines.push('');
    }
    writeNewFile(join(outPath, 'scenario.json'), jsonBuf);
    writeNewFile(join(outPath, 'dialogue.txt'), scriptLines.join('\n'));
    return {
      type: 'scenario',
      name: input.name,
      functions: sc.functions.length,
      dialogueRefs: linked.totalDialogueRefs,
      matchedMbin: linked.matchedMbin,
      resolvedAudio: linked.resolvedAudio,
      outputDir: outPath,
    };
  }

  if (type === 'dt') {
    const parsed = parseDtTable(input.buf, input.name);
    const jsonBuf = Buffer.from(JSON.stringify({source: input.name, ...parsed}, null, 2));
    const target = outExt === '.json' ? outPath : join(outPath, basename(input.name, extname(input.name)) + '.json');
    writeNewFile(target, jsonBuf);
    return {type: 'dt', format: parsed.format, name: input.name, count: parsed.count ?? parsed.sectionCount, output: target};
  }

  throw new Error(`不支持转换类型: ${type}`);
}

function makeFilterMatcher(pattern) {
  if (!pattern) return () => true;
  if (pattern.includes('*') || pattern.includes('?')) {
    const escaped = pattern
      .replace(/\\/g, '/')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    const re = new RegExp('^' + escaped + '$', 'i');
    return n => re.test(n.replace(/\\/g, '/'));
  }
  const needle = pattern.replace(/\\/g, '/').toLowerCase();
  return n => n.replace(/\\/g, '/').toLowerCase().includes(needle);
}

function runVerifyArchive(arcPath, opts) {
  const src = openArchiveSource(arcPath, opts);
  try {
    const arc = archive(src);
    const matchFilter = makeFilterMatcher(opts.filter);
    const talkByNum = opts.audioPath ? buildTalkIndex(opts.audioPath, opts) : null;
    const mbinByStem = new Map();
    if (opts.type === 'all' || opts.type === 'scenario') {
      for (const f of arc.files) {
        if (f.name.endsWith('.mbin')) {
          mbinByStem.set(basename(f.name, '.mbin').toLowerCase(), f);
        }
      }
    }

    const counts = {fnt: 0, mbin: 0, itp: 0, itc: 0, it3: 0, scenario: 0, dt: 0};
    const details = {
      fntGlyphs: 0,
      mbinMessages: 0,
      itcFrames: 0,
      it3Nodes: 0,
      it3Submeshes: 0,
      it3Triangles: 0,
      it3EmbeddedTextures: 0,
      scenarioFunctions: 0,
      scenarioInstructions: 0,
      scenarioLinkedDialogue: 0,
      scenarioResolvedAudio: 0,
      dtEntries: 0,
    };

    for (const e of arc.files) {
      if (!matchFilter(e.name)) continue;
      const ext = extname(e.name).toLowerCase();
      let kind = null;
      if (['.fnt', '.mbin', '.itp', '.itc', '.it3'].includes(ext)) kind = ext.slice(1);
      else if (ext === '.bin' && /(?:^|\/)scenario\/2\/[^/]+\.bin$/i.test(e.name)) kind = 'scenario';
      else if (ext === '._dt' && SUPPORTED_DT_PATTERN.test(basename(e.name))) kind = 'dt';
      if (!kind) continue;
      if (opts.type !== 'all' && opts.type !== kind) continue;

      const buf = Buffer.concat([...arc.chunks(e)]);
      try {
        if (kind === 'fnt') {
          const f = parseFnt(buf);
          counts.fnt++;
          details.fntGlyphs += f.glyphCount;
        } else if (kind === 'mbin') {
          const m = parseMbin(buf);
          counts.mbin++;
          details.mbinMessages += m.count;
        } else if (kind === 'itp') {
          parseItp(buf);
          counts.itp++;
        } else if (kind === 'itc') {
          const c = parseItc(buf, {decodeFrames: true});
          counts.itc++;
          details.itcFrames += c.activeFrames;
        } else if (kind === 'it3') {
          const s = parseIt3(buf, {decodeTextures: true, decodeMeshes: true, decodeMaterials: true});
          counts.it3++;
          details.it3Nodes += s.nodeCount;
          details.it3Submeshes += s.totalSubmeshes || 0;
          details.it3Triangles += s.totalTriangles || 0;
          details.it3EmbeddedTextures += s.textureCount;
        } else if (kind === 'scenario') {
          const sc = parseEvoScenario(buf, {disassemble: true});
          counts.scenario++;
          details.scenarioFunctions += sc.functions.length;
          for (const fn of sc.functions) details.scenarioInstructions += fn.instructionCount;
          const mf = mbinByStem.get(basename(e.name, '.bin').toLowerCase());
          const mbin = mf ? parseMbin(Buffer.concat([...arc.chunks(mf)])) : null;
          const linked = linkScenarioDialogue(sc, mbin, {talkByNum});
          details.scenarioLinkedDialogue += linked.matchedMbin;
          details.scenarioResolvedAudio += linked.resolvedAudio;
        } else if (kind === 'dt') {
          const dt = parseDtTable(buf, e.name);
          counts.dt++;
          details.dtEntries += dt.count ?? dt.sectionCount ?? 0;
        }
      } catch (err) {
        throw new Error(`${e.name}: ${err.message}`);
      }
    }

    const totalVerified = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(
      JSON.stringify({
        archive: basename(arcPath),
        typeFilter: opts.type,
        filter: opts.filter,
        counts,
        totalVerified,
        details,
      })
    );
  } finally {
    src.close();
  }
}

const parsedCli = parseCli(process.argv.slice(2));
if (parsedCli.help) {
  console.log(USAGE);
  process.exit(0);
}
if (parsedCli.error) {
  console.error(USAGE);
  process.exit(1);
}

const {mode, opts, positional} = parsedCli;
try {
  if (mode === '--verify') {
    runVerifyArchive(positional[0], opts);
  } else if (mode === '--inspect') {
    const input = loadInput(positional, false, opts);
    try {
      const type = detectAssetType(input.name, input.buf);
      console.log(JSON.stringify(summarizeAsset(type, input.name, input.buf)));
    } finally {
      input.close();
    }
  } else if (mode === '--convert') {
    const outArg = positional[positional.length - 1];
    const input = loadInput(positional, true, opts);
    try {
      const type = detectAssetType(input.name, input.buf);
      console.log(JSON.stringify(convertAsset(type, input, outArg, opts)));
    } finally {
      input.close();
    }
  }
} catch (err) {
  console.error(JSON.stringify({error: err.message}));
  process.exitCode = 2;
}
